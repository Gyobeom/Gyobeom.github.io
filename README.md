# ⛏️ 이것저것 다해보는 개발자 — Tech Blog

> 실무의 문제를 파고들어 지식을 채굴하고, 매일 하나씩 원석을 쌓아가는 백엔드 기술 블로그입니다.

[![Live Site](https://img.shields.io/badge/Live-gyobeom.github.io-2563eb?style=flat-square&logo=githubpages&logoColor=white)](https://gyobeom.github.io/)
[![Astro](https://img.shields.io/badge/Astro-5.x-BC52EE?style=flat-square&logo=astro&logoColor=white)](https://astro.build/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Deploy](https://img.shields.io/github/actions/workflow/status/Gyobeom/Gyobeom.github.io/deploy.yml?style=flat-square&label=GitHub%20Pages)](https://github.com/Gyobeom/Gyobeom.github.io/actions)

🔗 **블로그 바로가기**: https://gyobeom.github.io/

---

## ✨ 컨셉 & 주요 기능

단순한 글 목록을 넘어, **글을 쓸 때마다 갱도가 깊어지고 원석이 쌓이는 '지식 채굴(Knowledge Mining)' 컨셉**으로 설계했습니다. 모든 통계와 원석 컬렉션은 빌드 시점에 콘텐츠 컬렉션에서 자동 계산됩니다.

| 영역 | 기능 |
|---|---|
| **⛏️ 지식 광산 대시보드** | 글 1편당 채굴 깊이 `-10m` 증가, 5단계 등급 게이지(`Lv.1 탐사 초입` ~ `Lv.5 대지 설계자`), 최근 28일 채굴 잔디 |
| **💎 태그별 원석 보관함** | 태그에 따라 사파이어(분산/메시징)·에메랄드(DB/성능)·자수정(AI/LLM)·호박석(운영/인프라)·크리스탈(백엔드) 원석 자동 분류, 원석 도감 클릭 필터링 및 툴팁 |
| **📖 테크 블로그 UX** | 다크 모드 기본 적용(라이트 전환 지원), 우측 고정 목차(Sticky TOC) + 스크롤 하이라이트, 상단 읽기 진행률 바, 예상 읽기 시간, 코드 블록 복사 버튼, 다이어그램 클릭 확대(Lightbox) |
| **🔍 검색 & SEO** | 홈 즉석 검색 + 태그/원석 복합 필터, `robots.txt`, `sitemap-index.xml`, `rss.xml`, `canonical`, Open Graph, Schema.org JSON-LD(`WebSite` / `BlogPosting`), 구글·네이버 소유권 인증 완료 |
| **📝 옵시디언 자동 동기화** | 로컬 Obsidian `기술블로그/` 노트와 `_assets/` 이미지를 `npm run sync-blog` 한 줄로 Astro 마크다운·정적 이미지로 자동 변환 |

---

## 🔄 글 작성 & 배포 파이프라인

```
[Obsidian 기술블로그/]
   ├── 초안/ · 발행완료/  (.md)
   └── _assets/           (다이어그램 PNG)
          │
          ▼  npm run sync-blog (scripts/sync-obsidian.mjs)
             • ![[이미지]] → ![](/images/...) 변환 및 복사
             • 발행 메모 콜아웃 · 내부 위키링크 자동 제거
             • description 자동 추출
          │
          ▼  git push origin main
[GitHub Actions (.github/workflows/deploy.yml)]
          │  Astro 정적 빌드 (dist/)
          ▼
[GitHub Pages] → https://gyobeom.github.io/
```

---

## 🚀 로컬 실행 & 매일 발행 루틴

### 1. 의존성 설치 및 로컬 미리보기
```bash
npm install
npm run dev        # http://localhost:4321
```

### 2. 옵시디언에서 글 쓰고 바로 발행하기
```bash
npm run sync-blog  # 옵시디언 노트 & 이미지 자동 동기화
npm run build      # 로컬 정적 빌드 검증
git add .
git commit -m "post: 새 글 제목"
git push origin main
```

> `main` 브랜치에 푸시하면 GitHub Actions가 약 30~40초 내에 `https://gyobeom.github.io/`로 자동 배포합니다.

---

## 🗂️ 프로젝트 구조

```text
.
├── .github/workflows/
│   └── deploy.yml                # GitHub Pages 자동 빌드·배포 워크플로
├── public/
│   ├── images/                   # 동기화된 블로그 다이어그램 이미지
│   └── robots.txt                # 검색엔진 크롤러 및 Sitemap 안내
├── scripts/
│   └── sync-obsidian.mjs         # Obsidian → Astro 자동 동기화 스크립트
├── src/
│   ├── content.config.ts         # Astro Content Layer 스키마
│   ├── content/blog/             # 발행 대상 마크다운 글
│   ├── layouts/
│   │   └── BaseLayout.astro      # 공통 헤더·푸터·다크모드·SEO/JSON-LD
│   ├── pages/
│   │   ├── index.astro           # 홈 (지식 광산 대시보드 · 검색 · 글 목록)
│   │   ├── about.astro           # 소개 페이지
│   │   ├── rss.xml.ts            # RSS 피드 생성
│   │   ├── posts/[...slug].astro # 글 상세 (Sticky TOC · Lightbox · 코드 복사)
│   │   └── tags/                 # 태그 목록 및 태그별 아카이브
│   ├── styles/
│   │   └── global.css            # 다크/라이트 테마 및 반응형 스타일
│   └── utils/
│       └── mining.ts             # 원석 분류 · 채굴 깊이 · 등급 · 28일 로그 계산
└── astro.config.mjs              # Astro · Sitemap · Shiki 하이라이팅 설정
```

---

## 🛠️ Tech Stack

- **Framework**: Astro 5 (Static Site Generation, Content Layer API)
- **Language**: TypeScript, CSS Variables (Zero runtime UI framework)
- **Syntax Highlighting**: Shiki (`github-light` / `github-dark`)
- **Typography**: Pretendard Variable
- **CI/CD & Hosting**: GitHub Actions + GitHub Pages

---

## 👤 Author

- **이교범 (Gyobeom Lee)** · Backend Engineer
- Blog: https://gyobeom.github.io/
- GitHub: https://github.com/Gyobeom
- Email: ikiscc@gmail.com
