import { createHash } from 'node:crypto';
import path from 'node:path';
import { cloudflare } from '@cloudflare/vite-plugin';
import { staticAssetsAdapter } from '@vinext/cloudflare/cache/static-assets-adapter';
import vinext from 'vinext';
import { defineConfig } from 'vite';
import { patchCssModules } from 'vite-css-modules';

export default defineConfig({
  plugins: [
    patchCssModules({ exportMode: 'default' }),
    vinext({
      cache: { cdn: staticAssetsAdapter() },
      prerender: { routes: '*' },
    }),
    cloudflare({
      viteEnvironment: {
        name: 'rsc',
        childEnvironments: ['ssr'],
      },
    }),
  ],
  optimizeDeps: {
    // 開発サーバーで Mantine が二重に読み込まれると、MantineProvider の Context が共有されず全画面がエラーになる。
    exclude: ['@mantine/core', '@mantine/hooks'],
  },
  css: {
    modules: {
      // サーバーとクライアントのビルドで同じクラス名になるように、ファイルのパスから生成する。
      generateScopedName(name: string, filename: string) {
        const relativePath = path.relative(import.meta.dirname, filename.replace(/\?.*$/, '')).replaceAll('\\', '/');
        return `_${name}_${createHash('sha256').update(relativePath).digest('hex').slice(0, 7)}`;
      },
    },
  },
});
