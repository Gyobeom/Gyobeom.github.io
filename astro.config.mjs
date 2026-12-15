import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// 배포 도메인 확정 시 site 값을 본인 주소로 변경하세요.
// 예: GitHub Pages -> 'https://<username>.github.io'
// 예: Cloudflare Pages -> 'https://<project>.pages.dev'
export default defineConfig({
  site: 'https://gyobeom.github.io',
  integrations: [sitemap()],
  markdown: {
    shikiConfig: {
      themes: {
        light: 'github-light',
        dark: 'github-dark',
      },
    },
  },
});
