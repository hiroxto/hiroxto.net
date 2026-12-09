import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const rootDirPath = path.resolve(__dirname, '..');
const trackedFiles = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
  cwd: rootDirPath,
  encoding: 'utf8',
})
  .split('\n')
  .filter((filePath) => filePath !== '');
const trackedFileSet = new Set(trackedFiles);

// テストは対象の実装と同じディレクトリに置き、ファイル名を実装のファイル名から始める。
// 例: lib/foo/bar.ts のテストは lib/foo/bar.test.ts、観点ごとに分ける場合は lib/foo/bar-<観点>.test.ts とする。
function findTestSubject(testFilePath: string): string | null {
  const dirPath = path.posix.dirname(testFilePath);
  const testBaseName = path.posix.basename(testFilePath).replace(/\.test\.tsx?$/, '');
  const nameParts = testBaseName.split('-');

  for (let length = nameParts.length; length > 0; length -= 1) {
    const subjectBaseName = nameParts.slice(0, length).join('-');
    for (const extension of ['.ts', '.tsx']) {
      const subjectPath = path.posix.join(dirPath, `${subjectBaseName}${extension}`);
      if (trackedFileSet.has(subjectPath)) {
        return subjectPath;
      }
    }
  }

  return null;
}

describe('テストファイルの配置', () => {
  it('テストファイルは *.test.ts または *.test.tsx とし、ほかの拡張子や *.spec.* は使わない', () => {
    // Vitest の既定の検出対象（*.{test,spec}.?(c|m)[jt]s?(x)）を対象にする。
    const testFiles = trackedFiles.filter((filePath) => /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(filePath));

    expect(testFiles.filter((filePath) => !/\.test\.tsx?$/.test(filePath))).toEqual([]);
  });

  it('test/ 以外のテストファイルは、同じディレクトリに名前の先頭が一致する実装ファイルがある', () => {
    const testFiles = trackedFiles.filter(
      (filePath) => /\.test\.tsx?$/.test(filePath) && !filePath.startsWith('test/'),
    );

    expect(testFiles.filter((testFilePath) => findTestSubject(testFilePath) == null)).toEqual([]);
  });
});
