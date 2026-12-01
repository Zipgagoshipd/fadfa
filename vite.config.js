import { defineConfig } from 'vite';

// 폰트 CSS에서 구형 woff 대체 파일을 빼서 빌드 용량을 줄인다 (woff2만 사용)
const woff2Only = {
  name: 'woff2-only',
  enforce: 'pre',
  transform(code, id) {
    if (!/@fontsource[\\/].*\.css/.test(id)) return null;
    return code.replace(/,\s*url\([^)]+\.woff\)\s*format\('woff'\)/g, '');
  },
};

export default defineConfig({
  base: './',
  plugins: [woff2Only],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 6000,
    assetsInlineLimit: 0,
  },
  server: { host: true },
});
