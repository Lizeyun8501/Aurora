// V30-#2 段③（Bravo）: mobile 首个 vitest 基建——jsdom + react;alias 与
// vite.config.ts 主构建同源（shared/ui-components·design-tokens·shared-types——
// 首跑「Failed to resolve @aurora/design-tokens」即缺 alias 实证）。主 App 构建
// 多入口 singlefile 与测试无关,独立最小配置。
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@aurora/shared-types': new URL('../../shared/types/src/index.ts', import.meta.url).pathname,
      '@aurora/ui-components': new URL('../../shared/ui-components/src/index.ts', import.meta.url).pathname,
      '@aurora/design-tokens': new URL('../../apps/desktop/src/design/tokens.ts', import.meta.url).pathname,
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
