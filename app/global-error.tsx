'use client';

// Mantine の CSS は app/layout.tsx で読み込む。ここで CSS を import すると、vinext では layout の CSS が画面ごとの CSS より後に適用され、ボタンの余白などが崩れる。Issue: https://github.com/cloudflare/vinext/issues/5051
import { MantineProvider, Stack, Text, Title } from '@mantine/core';
import { InternalLink } from '@/components/common/internal-link';
import { SitePageFrame } from '@/components/common/site-page-frame';

export default function GlobalErrorPage() {
  return (
    <html lang="ja-JP">
      <body>
        <MantineProvider>
          <SitePageFrame>
            <Stack gap="md">
              <Title order={1}>Something went wrong!</Title>
              <Text>
                <InternalLink href="/">トップページへ</InternalLink>
              </Text>
            </Stack>
          </SitePageFrame>
        </MantineProvider>
      </body>
    </html>
  );
}
