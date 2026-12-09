import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import sitemap from '@/app/sitemap';
import { loadTrainNumberContent } from '@/lib/train-number/load-train-number-content';
import { trainNumberPageEntries } from '@/lib/train-number/page-config';

const rootDirPath = path.resolve(__dirname, '../..');
const contentSlugs = readdirSync(path.join(rootDirPath, 'lib/train-number/content'))
  .filter((fileName) => fileName.endsWith('.md'))
  .map((fileName) => fileName.slice(0, -'.md'.length))
  .sort();

describe('列車番号メモの改正版', () => {
  it('content/*.md の改正版ごとに、ページ設定が日付順に並んでいる', () => {
    expect(trainNumberPageEntries.map((entry) => entry.slug)).toEqual(contentSlugs);
  });

  it.each(contentSlugs)('%s の Markdown を読み込める', (slug) => {
    expect(loadTrainNumberContent(`${slug}.md` as Parameters<typeof loadTrainNumberContent>[0])).toMatch(/\S/);
  });

  it.each(contentSlugs)('%s のページとサイトマップの項目がある', (slug) => {
    expect(existsSync(path.join(rootDirPath, `app/tools/train-number/${slug}/page.tsx`))).toBe(true);
    expect(sitemap().map((entry) => entry.url)).toContain(`https://hiroxto.net/tools/train-number/${slug}`);
  });
});
