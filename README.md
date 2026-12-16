# hiroxto.net

Code of hiroxto.net

## ローカルでの確認

開発中は `npm run dev` を実行し、`http://localhost:3000` にアクセスする。
Cloudflare Workers 向けのビルドと配信を確認する場合は、次の順に実行する。

```sh
npm run build:cf
npm run preview
```

プレビューの接続先は起動時に表示される URL を使用する。
これらのコマンドは本番環境へのデプロイを行わない。

OG URL とサイトマップの URL は、ローカル・プレビュー環境でも `https://hiroxto.net` を使用する。
画面の表示・操作と内部リンクの遷移は、アクセスしたローカル・プレビュー環境で確認できる。

## 静的生成とキャッシュ

ページは vinext のビルド時に静的生成し、Workers Static Assets に配置したキャッシュから Worker が返す。
`searchParams` を使う `/tools/tokyometro-transfer-search` は動的描画のため、アクセスのたびに Worker で描画する。
静的ファイルは Workers Static Assets から配信する。
メタ情報の生成でリクエストヘッダーを参照すると動的描画になるため、URL の基準には
`lib/metadata/site-origin.ts` の固定値を使用する。

このキャッシュには次の制約がある。

- 読み取り専用で、ISR や `revalidatePath` などの再検証には対応しない。コンテンツの更新には再ビルドとデプロイが必要。
- 保存するのはページ単位の応答だけで、`'use cache'` などのデータキャッシュには対応しない。使う場合は、`vite.config.ts` の `cache.data` に保存先を設定する必要がある。

キャッシュは `npm run build:cf` の中で `dist/client/_vinext/static-cache` に配置する。
同時に `dist/server/wrangler.json` が生成され、`wrangler deploy` と `wrangler preview` は `wrangler.jsonc` の代わりにこのファイルを読み込む。
このため、Workers Builds のビルドコマンドは `npm run build:cf` にする必要がある。ビルドせずにデプロイするとエラーになる。
