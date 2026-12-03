import { defineConfig } from 'vite';

// 部署到 GitHub Pages 的子路径（https://<账号>.github.io/<仓库名>/），资源用相对路径引用
export default defineConfig({
  base: './',
});
