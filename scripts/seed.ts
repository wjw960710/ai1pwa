/**
 * 寫入 seed 檔：`pnpm menu seed:set <app> <base64>`。
 *
 * <base64> 是 app 內「複製 seed 指令」產生的**加密整包**(密文信封的 records 陣列，base64)。
 * 本腳本只把它解 base64 後原樣寫進 `seed/<app>.json`(已進版控、內容為密文)，
 * 不需要、也拿不到 KEY——KEY 全程只在瀏覽器。寫入後跑 `pnpm menu build` 即把它烤進 app JS。
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(import.meta.url), '../..');
const SEED_DIR = path.join(ROOT, 'seed');

async function main(): Promise<void> {
  const app = process.argv[2];
  const b64 = process.argv[3];
  if (!app || !b64) {
    console.error('用法：pnpm menu seed:set <app> <base64>');
    process.exit(1);
  }

  let json: string;
  try {
    json = Buffer.from(b64, 'base64').toString('utf8');
    JSON.parse(json); // 僅驗證合法 JSON；內容為密文，不檢查欄位
  } catch {
    console.error('base64 解碼或 JSON 解析失敗，請確認是從 app 複製的完整指令。');
    process.exit(1);
  }

  const safe = app.replace(/[^a-z0-9_-]/gi, '');
  if (!safe) {
    console.error(`非法 app 名稱：${app}`);
    process.exit(1);
  }

  await fs.mkdir(SEED_DIR, { recursive: true });
  const file = path.join(SEED_DIR, `${safe}.json`);
  await fs.writeFile(file, `${JSON.stringify(JSON.parse(json), null, 2)}\n`, 'utf8');
  console.log(`已寫入 ${path.relative(ROOT, file)}（${json.length} B 密文）。接著跑 pnpm menu build 即可烤入。`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
