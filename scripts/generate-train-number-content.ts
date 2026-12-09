import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const contentDirPath = path.resolve(__dirname, '../lib/train-number/content');
const generatedDirPath = path.resolve(__dirname, '../lib/train-number/gen');

// content/*.md ごとに、同名の gen/*.ts を生成する。
// --check を付けると書き込まず、生成結果と異なるファイル・不足しているファイル・対応する Markdown がないファイルを報告して終了コード 1 で終わる。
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
    `// This file is generated from ${sourceFileName} by \`npm run generate:train-number-content\`. Do not edit directly.`,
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
  const problems: string[] = [];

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
      problems.push(`lib/train-number/gen/${name}.ts がありません`);
    } else if (currentSource !== generatedSource) {
      problems.push(`lib/train-number/gen/${name}.ts が content/${name}.md の生成結果と異なります`);
    }
  }

  for (const name of await listBaseNames(generatedDirPath, '.ts')) {
    if (!contentNames.includes(name)) {
      problems.push(`lib/train-number/gen/${name}.ts に対応する content/${name}.md がありません`);
    }
  }

  if (problems.length > 0) {
    console.error(
      [
        ...problems,
        'lib/train-number/content/*.md を編集し、npm run generate:train-number-content で再生成してください。',
      ].join('\n'),
    );
    process.exitCode = 1;
  }
}

await main();
