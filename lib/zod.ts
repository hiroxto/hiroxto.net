import { z } from 'zod';

// Zod は既定で new Function を使い、unsafe-eval を許可しない CSP に違反する。設定はスキーマの定義時に読まれるため、定義より前に無効にする。
z.config({ jitless: true });

export { z };
