# 이교범 기술 블로그 (Astro)

옵시디언 `기술블로그/` 노트를 그대로 동기화해 무료로 배포하는 개인 기술 블로그입니다.

## 매일 글 올리는 루틴 (3줄)
```bash
npm run sync-blog     # 옵시디언 기술블로그/ 글 + 이미지 자동 동기화
npm run dev           # http://localhost:4321 로컬 미리보기
git add . && git commit -m "post: 새 글 제목" && git push
```

## 무료 배포 방법 (택 1)
1. **Cloudflare Pages (추천)**: GitHub 저장소 연결 → Build command `npm run build`, Output directory `dist` → 완료!
2. **GitHub Pages**: 저장소 Settings → Pages → Source를 **GitHub Actions**로 선택 → `main` push 시 자동 배포!
