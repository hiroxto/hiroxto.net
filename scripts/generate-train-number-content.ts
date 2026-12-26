import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const contentDirPath = path.resolve(__dirname, '../lib/train-number/content');
const generatedDirPath = path.resolve(__dirname, '../lib/train-number/gen');

// content/*.md ごとに、同名の gen/*.ts を生成する。
// --check を付けると書き込まず、生成結果と異なるファイル・不足しているファイル・対応する Markdown がないファイルを、問題の種類に応じた対処方法とともに報告して終了コード 1 で終わる。
const isCheckMode = process.argv.includes('--check');

function normalizeLineEndings(value: string): string {
  return value.replaceAll('\r\n', '\n');
}

function createGeneratedSource(markdownContent: string, sourceFileName: string): string {
  const normalizedContent = normalizeLineEndings(markdownContent);
  const hasTrailingNewline = normalizedContent.endsWith('\n');
  const lines = (hasTrailingNewline ? normalizedContent.slice(0, -1) : normalizedContent).split('\n');
  const formattedLines = lines.map((line) => `  ${JSON.stringify(line)},`).join('\n');
  const suffixLine = hasTrailingNewline ? "].join('\\n')}\\n`;" : "].join('\\n')}`;";

  return [
    `// This file is generated from ${sourceFileName} by \`mise run generate:train-number-content\`. Do not edit directly.`,
    'export const content = `${[',
    formattedLines,
    suffixLine,
    '',
  ].join('\n');
}

async function listBaseNames(dirPath: string, extension: string): Promise<string[]> {
  return (await readdir(dirPath))
    .filter((fileName) => fileName.endsWith(extension))
    .map((fileName) => fileName.slice(0, -extension.length))
    .sort();
}

async function readFileIfExists(filePath: string): Promise<string | null> {
  try {
    return await readFile(filePath, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

async function main(): Promise<void> {
  const contentNames = await listBaseNames(contentDirPath, '.md');
  const regenerationProblems: string[] = [];
  const orphanProblems: string[] = [];

  for (const name of contentNames) {
    const markdownContent = await readFile(path.join(contentDirPath, `${name}.md`), 'utf8');
    const generatedSource = createGeneratedSource(markdownContent, `${name}.md`);
    const generatedFilePath = path.join(generatedDirPath, `${name}.ts`);

    if (!isCheckMode) {
      await writeFile(generatedFilePath, generatedSource, 'utf8');
      continue;
    }

    const currentSource = await readFileIfExists(generatedFilePath);
    if (currentSource == null) {
      regenerationProblems.push(`lib/train-number/gen/${name}.ts がありません`);
    } else if (currentSource !== generatedSource) {
      regenerationProblems.push(`lib/train-number/gen/${name}.ts が content/${name}.md の生成結果と異なります`);
    }
  }

  for (const name of await listBaseNames(generatedDirPath, '.ts')) {
    if (!contentNames.includes(name)) {
      orphanProblems.push(`lib/train-number/gen/${name}.ts に対応する content/${name}.md がありません`);
    }
  }

  const messages = [...regenerationProblems, ...orphanProblems];
  if (regenerationProblems.length > 0) {
    messages.push(
      'lib/train-number/content/*.md を編集し、mise run generate:train-number-content で再生成してください。',
    );
  }
  // 再生成では gen/*.ts を削除しないため、対応する Markdown がないファイルは手作業で削除する必要がある。
  if (orphanProblems.length > 0) {
    messages.push(
      'content/*.md を削除・改名した場合は、対応しなくなった lib/train-number/gen/*.ts を削除してください。',
    );
  }

  if (messages.length > 0) {
    console.error(messages.join('\n'));
    process.exitCode = 1;
  }
}

await main();
