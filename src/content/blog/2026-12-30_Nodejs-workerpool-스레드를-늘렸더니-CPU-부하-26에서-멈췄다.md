---
title: "Node.js workerpool 스레드를 늘렸더니 CPU 부하 26에서 멈췄다 — 작업 성격별 스레드 분리 튜닝기"
description: "분산 수집 워커를 튜닝하던 시기, 워커 VM 한 대 사양은 Azure Standard_B2ls_v2 (2 vCPU / 4 GiB RAM)였다. 수집 속도를 끌어올리려고 Node.js의 workerpool 스레드 수를 무작정 늘려 보았다."
date: 2026-12-30
tags: ["Node.js", "성능최적화", "workerpool", "백엔드", "트러블슈팅"]
---
---

## 1. 문제 상황 — "스레드를 늘리면 빨라지겠지"가 만든 역효과

분산 수집 워커를 튜닝하던 시기, 워커 VM 한 대 사양은 Azure **`Standard_B2ls_v2` (2 vCPU / 4 GiB RAM)**였다. 수집 속도를 끌어올리려고 Node.js의 `workerpool` 스레드 수를 무작정 늘려 보았다.

결과는 기대와 정반대였다.
- **CPU 부하(Load Average)가 26을 넘기며 치솟더니 처리량이 오히려 멈춰 버렸다.**
- 2 vCPU 환경에서 수많은 워커 스레드가 동시에 CPU와 메모리를 차지하려 들면서, 실제 수집보다 **컨텍스트 스위칭과 V8 GC 경합**에 시간을 다 쏟고 있었던 것이다.

![blog-12-workerpool-cpu-tuning](/images/blog-12-workerpool-cpu-tuning.png)
*[그림 1] 2 vCPU VM에서 스레드만 늘렸을 때의 CPU 부하 26 정체와 작업 성격별 스레드 분리 튜닝 결과*

---

## 2. 원인 분석 — "기다리는 일"과 "계산하는 일"을 섞어 두었다

Node.js에서 `worker_threads` 기반의 `workerpool`을 쓸 때 가장 흔히 놓치는 사실 두 가지가 있다.

1. **워커 스레드 1개는 공짜가 아니다**: 각 워커 스레드는 독립된 V8 엔진, 이벤트 루프, 힙 메모리를 따로 가진다(스레드당 기본 메모리 약 11MB 이상 + 파싱 시 추가 힙 점유).
2. **CPU 계산은 코어 수가 물리적 상한이다**: 2 vCPU 서버에서 CPU를 많이 쓰는 JS 계산을 스레드 10개로 돌려 봐야 동시에 실행되는 건 2개뿐이고, 나머지 8개는 실행 대기열에서 줄만 서며 Load Average만 끌어올린다.

우리 수집 워커가 처리하는 일은 사실 성격이 완전히 다른 두 가지였다.

| 작업 종류 | 주요 병목 성격 | CPU · 메모리 부담 |
|---|---|---|
| **링크 수집** (목록 페이지 조회) | 외부 HTTP 응답 **기다림(I/O)** 비중이 큼 | 낮음 |
| **문서 수집** (본문 HTML 파싱·정규식·가공) | DOM 파싱·텍스트 가공 **계산(CPU·힙)** 비중이 큼 | 높음 |

이 둘을 구분하지 않고 스레드 수만 일괄적으로 키웠으니, 무거운 문서 파싱 작업들이 2 vCPU를 점령하면서 VM 전체가 멈춰 설 수밖에 없었다.

---

## 3. 해결 — 작업 종류마다 스레드 수를 다르게 둔 구성

병목 성격을 분리한 뒤, 워커 프로세스 구성을 두 갈래로 재설계했다.

1. **링크 수집: 5스레드 병렬 구성**
   - 목록 조회는 대부분 네트워크 응답을 기다리는 시간이다. 코어 수(2 vCPU)보다 넉넉하게 **5스레드**를 두어, 한 스레드가 응답을 기다리는 동안 다른 스레드가 요청을 이어가도록 했다.
2. **문서 수집: 1스레드 + 4건 배치 처리**
   - 본문 HTML 파싱과 가공은 CPU와 힙 메모리를 크게 점유한다. 스레드를 여러 개 띄워 경합시키기보다 **1스레드로 제한**해 CPU 부하 폭증을 막고, 대신 한 번에 **4건씩 배치**로 묶어 처리 효율을 챙겼다.

```js
const workerpool = require('workerpool');

// 1) 링크 수집 (I/O 대기 비중 높음): 5스레드 + 대기열 상한으로 메모리 폭증 방지
const linkPool = workerpool.pool(__dirname + '/link-worker.js', {
  maxWorkers: 5,
  maxQueueSize: 500, // 기본값은 무제한이라 반드시 상한 지정
});

// 2) 문서 수집 (HTML 파싱·가공 CPU/힙 비중 높음): 1스레드 고정 + 4건 단위 배치 전달
const docPool = workerpool.pool(__dirname + '/doc-worker.js', {
  maxWorkers: 1,
  maxQueueSize: 200,
});

async function runDocBatch(docs) {
  // 4건씩 묶어 전달해 postMessage 직렬화 횟수와 CPU 경합을 함께 줄임
  return await docPool.exec('parseDocumentBatch', [docs.slice(0, 4)]);
}
```

> [!warning] `workerpool`의 숨은 함정: `maxQueueSize`
> `workerpool`은 기본 설정에서 `maxQueueSize`가 **무제한**이다. 입력 속도가 처리 속도보다 빠르면 대기열이 메모리에 끝없이 쌓여 OOM으로 이어질 수 있으므로, 반드시 `maxQueueSize` 상한을 두고 앞단 큐의 prefetch와 함께 백프레셔를 걸어야 한다.

---

## 4. 감이 아니라 지표로 판단하기 — 이벤트 루프 사용률

실무에서 "스레드를 늘려야 하나, 동시 요청 수만 늘려야 하나"를 헷갈릴 때는 **`performance.eventLoopUtilization()`**으로 먼저 확인하면 명확하다.

```js
const { performance } = require('node:perf_hooks');

let prev = performance.eventLoopUtilization();
setInterval(() => {
  const now = performance.eventLoopUtilization(prev);
  console.log(`Event Loop Utilization: ${(now.utilization * 100).toFixed(1)}%`);
  prev = performance.eventLoopUtilization();
}, 5000);
```

- **사용률이 낮은데(예: 20%) 느리다** → 기다림(I/O) 병목. 워커 스레드를 늘리기 전에 비동기 동시 요청 수나 커넥션 재사용(`keepAlive`)을 먼저 조절한다.
- **사용률이 90~100%에 붙어 있다** → 계산(CPU) 병목. 무거운 JS 연산을 `worker_threads` / `workerpool`로 빼내되, 스레드 수는 코어 수를 기준으로 보수적으로 잡는다.

---

## 5. 실측 결과와 정리

작업 종류에 맞춰 스레드 구성을 분리한 뒤 실측한 변화는 분명했다.

- **링크 수집 처리 속도**: 분당 **63.98건 → 208.39건 (약 3.3배 향상)**
- **CPU 부하 안정화**: 26을 넘기며 멈추던 Load Average가 정상 범위로 내려왔고, 메시지 큐 아키텍처 개선과 맞물려 **전체 워커 인프라도 30대에서 10대 미만**으로 줄일 수 있었다.

돌아보면 가장 큰 교훈은 단순하다. **"병렬 처리를 늘리면 무조건 빨라진다"는 착각을 버리고, 기다리는 일은 넓게·계산하는 일은 좁고 안정적으로 나누는 것**이 제한된 사양의 VM에서 최대 처리량을 뽑아내는 지름길이었다.

---

### 관련 노트
- 스레드 풀과 worker_threads
- 이벤트 루프 블로킹과 양보
- 스트림과 백프레셔·메모리 관리
