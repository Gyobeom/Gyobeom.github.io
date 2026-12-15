---
title: "INSERT IGNORE가 만든 200쌍 중 200번 교착 — ON DUPLICATE KEY UPDATE와 잠금 순서로 해결하기"
description: "수집 운영 대시보드에서 여러 운영자가 같은 수집 그룹 설정을 동시에 수정할 수 있는 API를 만들고 있었다. 그룹 행이 아직 없으면 만들고, 이미 있으면 상태를 확인해 수정해야 했기 때문에 처음에는 아주 익숙한 \"없으면 넣기\" 패턴을 썼다."
date: 2026-12-15
tags: ["DB", "MariaDB", "Deadlock", "트랜잭션", "동시성"]
---
---

## 1. 배경 — "없으면 넣고, 있으면 수정"하는 흔한 패턴에서 터진 교착

수집 운영 대시보드에서 여러 운영자가 같은 수집 그룹 설정을 동시에 수정할 수 있는 API를 만들고 있었다. 그룹 행이 아직 없으면 만들고, 이미 있으면 상태를 확인해 수정해야 했기 때문에 처음에는 아주 익숙한 "없으면 넣기" 패턴을 썼다.

```sql
BEGIN;
  -- 1. 행이 없으면 생성, 이미 있으면 무시
  INSERT IGNORE INTO collection_groups (name, ...) VALUES (?, ...);

  -- 2. 행을 잠그고 최신 상태를 읽어 수정
  SELECT * FROM collection_groups WHERE name = ? FOR UPDATE;
  UPDATE collection_groups SET ... WHERE name = ?;
COMMIT;
```

혼자 테스트할 때는 아무 문제가 없었다. 그런데 도커 환경에서 같은 수집 그룹에 동시 요청을 보내는 테스트를 돌려 보니 **200쌍 중 200번, 말 그대로 100% 확률로 DB 교착(Deadlock, ERROR 1213)**이 발생했다.

---

## 2. 원인 — `INSERT IGNORE`가 남긴 공유 잠금(S-Lock)의 함정

처음에는 *"무시(IGNORE)하고 지나갔는데 왜 락이 걸리지?"* 싶었다. 하지만 InnoDB의 중복 키 검사 동작을 들여다보니 이유가 명확했다.

![blog-02-insert-ignore-deadlock](/images/blog-02-insert-ignore-deadlock.png)
*[그림 1] 두 트랜잭션이 INSERT IGNORE로 S-Lock을 동시에 잡은 뒤 X-Lock 승격을 시도하며 교착되는 과정*

1. 트랜잭션 **T1**이 `INSERT IGNORE`를 실행한다. 행이 이미 존재해 삽입은 무시되지만, InnoDB는 고유 키 중복을 확인하는 과정에서 **기존 행에 공유 잠금(S-Lock)**을 잡는다.
2. 같은 순간 **T2**도 `INSERT IGNORE`를 실행한다. **S-Lock끼리는 서로 호환**되므로 T2 역시 대기 없이 같은 행의 **S-Lock**을 동시에 획득한다.
3. 이제 T1이 `SELECT ... FOR UPDATE`(또는 `UPDATE`)를 실행하며 **배타 잠금(X-Lock)**으로 승격을 요청한다. T2가 S-Lock을 쥐고 있으므로 T1은 대기한다.
4. T2 역시 X-Lock 승격을 요청한다. T1이 S-Lock을 쥐고 있으므로 T2도 대기한다.
5. **서로 상대방의 S-Lock이 풀리기를 기다리는 교착 상태**가 완성되고, DB는 둘 중 하나를 강제로 롤백한다(`ERROR 1213`).

즉, `INSERT IGNORE` 뒤에 같은 행을 수정하는 구조는 **동시 요청이 겹치는 순간 거의 확정적으로 교착이 나는 안티패턴**이었다.

---

## 3. 해결 — `ON DUPLICATE KEY UPDATE` + 이름 순 잠금 통일

해결의 핵심은 두 가지였다.

![blog-02-deadlock-fix](/images/blog-02-deadlock-fix.png)
*[그림 2] ON DUPLICATE KEY UPDATE로 X-Lock 직행 + 이름 순 정렬 잠금으로 교착을 0번으로 줄인 구조*

### ① S-Lock 승격 경로 제거 (`ON DUPLICATE KEY UPDATE`)

`INSERT IGNORE` 대신 `INSERT ... ON DUPLICATE KEY UPDATE`를 사용하면, 중복 키를 만났을 때 S-Lock을 거치지 않고 **처음부터 배타 잠금(X-Lock)**을 요청한다.

```sql
BEGIN;
  -- 중복이어도 처음부터 X-Lock으로 직렬화
  INSERT INTO collection_groups (name, ...)
  VALUES (?, ...)
  ON DUPLICATE KEY UPDATE name = VALUES(name);

  -- 잠금 안에서 최신 상태를 다시 읽고 판정
  SELECT * FROM collection_groups
  WHERE name IN (?)
  ORDER BY name ASC
  FOR UPDATE;

  UPDATE collection_groups SET ... WHERE name = ?;
COMMIT;
```

- T1이 먼저 X-Lock을 잡으면 T2는 S-Lock을 쥐지 못한 채 깔끔하게 대기한다.
- T1이 커밋하고 나면 T2가 X-Lock을 획득해 **반드시 최신 상태를 다시 읽은 뒤** 판정하고 수정한다.

### ② 여러 행을 다룰 때는 잠금 순서 통일 (`ORDER BY name ASC`)

만약 요청 하나가 그룹 A와 B를 함께 건드린다면, T1이 `A → B` 순서로 잠그고 T2가 `B → A` 순서로 잠글 때 또 다른 교착(순환 대기)이 생긴다. 이를 막기 위해 **항상 그룹 이름 오름차순으로 정렬한 뒤 잠금을 잡도록 순서를 통일**했다.

---

## 4. 검증 결과와 회고

도커 환경에서 같은 수집 그룹에 동시 쓰기 200쌍을 쏟아붓는 재현 시험을 다시 돌렸다.

| 구분 | 동시 쓰기 재현 (200쌍) | 결과 |
|---|---|---|
| 변경 전 (`INSERT IGNORE`) | **200쌍 중 200번 교착** | ERROR 1213 트랜잭션 롤백 |
| 변경 후 (`ON DUPLICATE KEY UPDATE` + 이름 순 잠금) | **200쌍 중 0번 교착** | 정상 직렬 처리 ✅ |

*(※ 운영 발생 빈도가 아니라 동시 쓰기 경합을 극대화한 도커 재현 시험 수치)*

### 돌아보며
"어차피 중복이면 무시되겠지"라는 가벼운 생각으로 쓴 `INSERT IGNORE`가 내부적으로는 공유 잠금을 남긴다는 걸 직접 재현해 보고서야 체감했다.

DB 동시성 제어의 원칙은 의외로 단순하다.
1. **나중에 수정할 행이라면 처음부터 배타 잠금(X-Lock)으로 들어가라** (S-Lock → X-Lock 승격 회피).
2. **여러 행을 잠글 때는 모든 트랜잭션이 항상 같은 순서로 잠그게 하라.**
