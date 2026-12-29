---
title: "수 분 걸리던 Azure VM 생성을 BullMQ 비동기 큐로 분리하고, DB 고유 키로 동시 생성 막기"
description: "수집 운영 대시보드에서는 운영자가 화면에서 Azure 워커 VM을 생성·삭제하거나, 수집 엔진이 담긴 VM 이미지를 직접 생성할 수 있다. 처음에는 이 기능을 일반적인 동기 HTTP API로 구현해 두었다."
date: 2026-12-29
tags: ["분산시스템", "BullMQ", "NestJS", "동시성", "백엔드"]
---
---

## 1. 배경 — HTTP 요청 하나가 십수 분씩 매달려 있었다

수집 운영 대시보드에서는 운영자가 화면에서 Azure 워커 VM을 생성·삭제하거나, 수집 엔진이 담긴 VM 이미지를 직접 생성할 수 있다. 처음에는 이 기능을 일반적인 동기 HTTP API로 구현해 두었다.

문제는 **클라우드 인프라 프로비저닝은 HTTP 요청-응답 주기에 전혀 어울리지 않는 장시간 작업**이라는 점이었다.

- **VM 생성**은 보통 몇 분, **VM 이미지 생성**은 십수 분 이상 걸린다.
- 그동안 브라우저와 프록시, NestJS API 서버가 연결을 계속 붙잡고 있어야 했다.
- 응답이 늦어지니 운영자가 "안 눌렸나?" 하고 버튼을 한 번 더 누르거나, 다른 운영자가 같은 이름의 VM을 동시에 생성하는 사고가 날 여지가 있었다.
- 기존 동기 경로에는 Azure SDK 호출에 **시간 상한(타임아웃)**도 걸려 있지 않아, 클라우드 측 응답이 지연되면 요청이 끝없이 매달리는 위험도 있었다.

결국 **요청 접수(API)와 실제 실행(워커)을 완전히 분리**하기로 결정했다.

![blog-11-bullmq-azure-vm-async](/images/blog-11-bullmq-azure-vm-async.png)
*[그림 1] 동기 HTTP 처리의 한계와 BullMQ 비동기 큐 분리 · DB 고유 키 동시 생성 차단 구조*

---

## 2. 왜 RabbitMQ가 아니라 BullMQ를 선택했을까?

이미 수집 파이프라인에는 RabbitMQ를 쓰고 있었지만, 대시보드 백엔드의 Azure 작업 큐에는 **BullMQ**를 선택했다. 두 프로젝트의 요구사항이 달랐기 때문이다.

| 관점 | RabbitMQ (수집 파이프라인) | BullMQ (대시보드 Azure 작업) |
|---|---|---|
| 네트워크 경계 | IDC 마스터 ↔ 클라우드 워커 (Shovel 필요) | **단일 백엔드 내부 (네트워크 경계 없음)** |
| 통합 비용 | 별도 브로커 라우팅·토폴로지 관리 | 이미 사용 중인 Redis + `@nestjs/bullmq`로 즉시 통합 |
| 주 목적 | 대량 메시지의 브로커 수준 전달 보장·중복 제거 | **장시간 백그라운드 작업 분리·재시도·진행 상태 관리** |

네트워크 경계도 없고 AMQP 라우팅이 필요한 상황도 아니었기에, 이미 운영 중인 Redis 위에서 NestJS와 자연스럽게 붙는 **BullMQ**가 가장 단순하고 유지보수하기 좋은 선택이었다.

---

## 3. 구조 개편 — 접수 즉시 응답, 별도 워커 실행, Slack 알림

개편 뒤 요청 흐름은 네 단계로 단순해졌다.

1. **API 서버(접수)**: 요청 파라미터를 검증하고, VM 작업 이력을 DB에 기록한 뒤 BullMQ 큐에 작업을 넣는다. 그리고 클라이언트에는 **즉시 접수 응답(`202 Accepted`)**을 반환한다.
2. **별도 처리 프로세스(워커)**: API 서버와 프로세스를 분리한 전용 워커가 큐에서 작업을 꺼내 Azure SDK를 실행한다.
3. **호출 시간 상한 적용**: 큐에서 실행하는 Azure 호출에는 명시적인 **시간 상한(타임아웃)**을 걸어, 클라우드 API가 멈춰도 워커가 영원히 점유되지 않게 막았다.
4. **결과 통지**: 작업이 끝나면 상태를 확정하고 **Slack으로 성공·실패 결과를 비동기 알림**으로 보낸다. 운영자는 화면을 켜두고 기다릴 필요가 없어졌다.

---

## 4. 핵심 난제 — 같은 이름 VM 동시 생성 레이스 컨디션 막기

비동기 큐로 옮기고 나니 즉시 응답이 돌아오면서 **동시 요청 충돌(Race Condition)**을 반드시 막아야 했다. 두 운영자가 거의 동시에 `worker-01` 생성을 누르면, 큐에 같은 이름의 생성 작업이 두 개 들어가 Azure 측에서 충돌하거나 리소스가 꼬일 수 있기 때문이다.

처음에 흔히 떠올리는 코드는 아래처럼 `SELECT`로 먼저 확인한 뒤 `INSERT`하는 방식이다.

```ts
// ❌ 레이스 컨디션에 취약한 Check-Then-Act 패턴
const active = await vmJobRepo.findOne({ where: { vmName, status: 'RUNNING' } });
if (active) throw new ConflictException('이미 진행 중인 작업입니다.');

// 두 요청이 위 SELECT를 동시에 통과하면, 둘 다 INSERT 후 큐에 적재됨!
const job = await vmJobRepo.save({ vmName, status: 'RUNNING' });
```

이 방식은 요청 A와 B가 0.01초 차이로 동시에 들어오면 둘 다 `active === null`을 보고 통과해 버린다.

### 해법: DB 고유 키(Unique Key)로 원자적 선점

애플리케이션 레벨의 조회를 믿지 않고, **DB의 고유 키 제약 조건으로 "같은 이름 VM의 활성 작업은 단 1건만 존재"**하도록 강제했다.

```sql
-- 진행 중(active_flag = 1)인 동일 VM 이름에 대해서만 고유 제약 적용
-- 완료·실패 시 active_flag를 NULL로 바꾸면 RDB 고유 키 특성상 과거 이력은 여러 건 보관 가능
ALTER TABLE vm_jobs
  ADD COLUMN active_flag TINYINT NULL,
  ADD UNIQUE KEY uq_vm_jobs_active_name (vm_name, active_flag);
```

MariaDB/MySQL에서는 고유 키 컬럼에 `NULL`이 들어가면 중복으로 보지 않는다. 그래서 작업이 진행 중일 때만 `active_flag = 1`을 넣고, 완료되거나 실패하면 `NULL`로 비워 주면 다음 두 가지를 동시에 얻을 수 있다.

- **동시 생성 100% 차단**: 두 요청이 동시에 들어와도 DB가 정확히 1건만 `INSERT`를 허용하고, 나머지는 `ER_DUP_ENTRY`로 즉시 실패(`409 Conflict`)한다.
- **이력 보존**: 작업이 끝난 뒤에는 같은 이름의 VM을 다시 삭제하거나 재생성해도 과거 작업 이력을 지우지 않고 그대로 남길 수 있다.

```ts
// ✅ DB 고유 키 선점 → BullMQ 적재 (큐 적재 실패 시 선점 해제)
async function enqueueVmCreate(vmName: string, payload: CreateVmDto) {
  let jobRow: VmJob;
  try {
    jobRow = await vmJobRepo.insert({
      vmName,
      status: 'QUEUED',
      activeFlag: 1, // UNIQUE(vm_name, active_flag)로 동시 생성 원자적 차단
    });
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw new ConflictException(`VM(${vmName})에 이미 진행 중인 작업이 있습니다.`);
    }
    throw err;
  }

  try {
    await vmQueue.add('create-vm', { jobId: jobRow.id, vmName, ...payload });
  } catch (err) {
    // 큐 적재 실패 시 활성 플래그를 해제해 다음 시도가 막히지 않도록 복구
    await vmJobRepo.update(jobRow.id, { status: 'FAILED', activeFlag: null });
    throw err;
  }

  return { jobId: jobRow.id, status: 'QUEUED' };
}
```

> [!note] 작업 성격에 따른 상태 저장소 분리
> 모든 작업 상태를 무조건 RDB에 넣지는 않았다. **VM 생성·삭제**는 이력 조회와 동시성 제어가 필수라 DB 테이블과 고유 키로 관리했고, 단발성 진행 추적만 필요한 **이미지 생성**은 Redis에 상태를 두어 가볍게 분리했다.

---

## 5. 정리

수 분~십수 분 걸리던 클라우드 인프라 작업을 비동기 큐로 분리하면서 얻은 실무 원칙은 세 가지다.

1. **장시간 외부 인프라 호출은 HTTP 연결에서 떼어낸다**: 접수 즉시 응답하고, 별도 워커 프로세스에서 시간 상한을 걸어 실행한 뒤 Slack 등으로 결과를 알린다.
2. **동시성 제어는 앱의 `SELECT`가 아니라 저장소의 원자적 제약으로 푼다**: `UNIQUE(vm_name, active_flag)`처럼 `NULL` 허용 고유 키를 활용하면 이력 보존과 동시 생성 차단을 깔끔하게 동시에 해결할 수 있다.
3. **큐 선택은 요구사항에 맞는 가장 단순한 쪽을 고른다**: 네트워크 경계와 브로커 라우팅이 필요하면 RabbitMQ, 단일 백엔드 내부의 비동기 작업 분리라면 BullMQ가 훨씬 가볍고 실용적이다.

---

### 관련 노트
- RabbitMQ vs BullMQ
- Lost Update와 비관적·낙관적 락
- 메시지 재전달과 멱등 처리
