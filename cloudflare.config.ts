import { bindings, defineConfig } from 'cf/config';

// 本番とプレビューで同じ設定を使う。
export default defineConfig({
  worker: {
    name: 'hiroxto-net-v2',
    entrypoint: 'vinext/server/fetch-handler',
    compatibilityDate: '2026-06-16',
    compatibilityFlags: ['nodejs_compat', 'global_fetch_strictly_public'],
    domains: ['hiroxto.net'],
    workersDev: false,
    previewUrls: true,
    observability: {
      enabled: true,
      traces: {
        enabled: true,
      },
      issues: {
        enabled: true,
      },
    },
    assets: {
      htmlHandling: 'none',
      notFoundHandling: 'none',
      // キャッシュの元ファイルは、直接配信されないように Worker を経由させる。
      runWorkerFirst: ['/_vinext/static-cache/*'],
    },
    env: {
      ASSETS: bindings.assets(),
    },
  },
});
