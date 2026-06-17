/**
 * 發布腳本：用 OAuth（你的 Google 帳號）把 dist 的 manifest.json 與各 app JS
 * 上傳/更新到指定的 Drive 資料夾。檔案歸你本人所有、用你的配額。
 *
 * 前置：
 *   1. 先跑 pnpm menu build。
 *   2. 在 env.local.ts 設好 driveFolderId / oauthClientId / oauthClientSecret。
 *   3. 跑一次 pnpm menu auth 完成登入（產生 oauth-token.local.json）。
 */
import { google } from 'googleapis';
import { createReadStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getEnv, assertOAuthEnv, type Env } from '../env.ts';

const ROOT = path.resolve(fileURLToPath(import.meta.url), '../..');
const DIST = path.join(ROOT, 'dist');

function mimeFor(file: string): string {
  if (file.endsWith('.json')) return 'application/json';
  if (file.endsWith('.js')) return 'text/javascript';
  return 'application/octet-stream';
}

async function makeDriveClient(env: Env) {
  const tokenPath = path.resolve(ROOT, env.oauthTokenPath);
  let tokens: { refresh_token?: string };
  try {
    tokens = JSON.parse(await fs.readFile(tokenPath, 'utf8'));
  } catch {
    throw new Error(`找不到 OAuth token：${tokenPath}。請先執行 pnpm menu auth 完成登入。`);
  }
  if (!tokens.refresh_token) {
    throw new Error('OAuth token 缺少 refresh_token，請重新執行 pnpm menu auth。');
  }
  const oauth2 = new google.auth.OAuth2(env.oauthClientId, env.oauthClientSecret);
  oauth2.setCredentials({ refresh_token: tokens.refresh_token });
  return google.drive({ version: 'v3', auth: oauth2 });
}

async function main(): Promise<void> {
  const env = await getEnv();
  assertOAuthEnv(env);

  const folderId = env.driveFolderId;
  if (!folderId) {
    throw new Error('缺少 driveFolderId。請在 env.local.ts 補上（參考 env.local.example.ts）。');
  }

  const drive = await makeDriveClient(env);

  // 收集要上傳的檔案：manifest.json + dist/apps/*.js
  const files: string[] = [path.join(DIST, 'manifest.json')];
  const appsDir = path.join(DIST, 'apps');
  for (const name of await fs.readdir(appsDir)) {
    if (name.endsWith('.js')) files.push(path.join(appsDir, name));
  }

  for (const filePath of files) {
    const name = path.basename(filePath);
    const mimeType = mimeFor(name);

    const existing = await drive.files.list({
      q: `'${folderId}' in parents and name = '${name}' and trashed = false`,
      fields: 'files(id,name)',
      spaces: 'drive',
    });
    let id = existing.data.files?.[0]?.id;

    if (id) {
      await drive.files.update({
        fileId: id,
        media: { mimeType, body: createReadStream(filePath) },
      });
      console.log(`  ↻ 更新 ${name}`);
    } else {
      const created = await drive.files.create({
        requestBody: { name, parents: [folderId] },
        media: { mimeType, body: createReadStream(filePath) },
        fields: 'id',
      });
      id = created.data.id ?? undefined;
      console.log(`  ＋ 建立 ${name}`);
    }

    // 殼子用 API key（匿名）讀取，檔案本身必須設為「知道連結者可檢視」。
    if (id) await ensureAnyoneReader(drive, id);
  }

  console.log(`完成 → Drive 資料夾 ${folderId}（已設為公開可讀）`);
}

/** 確保檔案有 anyone/reader 權限（API key 才讀得到）；已存在則略過。 */
async function ensureAnyoneReader(
  drive: ReturnType<typeof google.drive>,
  fileId: string,
): Promise<void> {
  const perms = await drive.permissions.list({ fileId, fields: 'permissions(id,type,role)' });
  const hasAnyone = perms.data.permissions?.some((p) => p.type === 'anyone');
  if (hasAnyone) return;
  await drive.permissions.create({
    fileId,
    requestBody: { type: 'anyone', role: 'reader' },
  });
}

main().catch((err) => {
  console.error(err.message ?? err);
  process.exit(1);
});
