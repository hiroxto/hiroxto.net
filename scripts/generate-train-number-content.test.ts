import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const rootDirPath = path.resolve(__dirname, '..');

describe('列車番号メモの生成ファイル', () => {
  it('gen/*.ts が content/*.md の生成結果と一致する場合、生成内容の検査が成功する', () => {
    expect(() =>
      execFileSync(process.execPath, ['scripts/generate-train-number-content.ts', '--check'], {
        cwd: rootDirPath,
        stdio: 'pipe',
      }),
    ).not.toThrow();
  });
});
