/**
 * 一次性 OAuth 登入。把 refresh token 存到 env.oauthTokenPath（gitignore）。
 *
 * 流程（loopback）：起一個本機 http server 當 redirect、開瀏覽器讓你授權、
 * 自動接住授權碼換 token 並寫檔。之後 `pnpm menu upload` 就用這份 token 上傳。
 *
 * 前置：在 env.local.ts 設好 oauthClientId / oauthClientSecret（Desktop app 類型）。
 */
import { google } from 'googleapis';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getEnv, assertOAuthEnv } from '../env.ts';

const ROOT = path.resolve(fileURLToPath(import.meta.url), '../..');
const SCOPES = ['https://www.googleapis.com/auth/drive'];

function openBrowser(url: string): void {
  const cmd =
    process.platform === 'win32' ? 'cmd' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '""', url] : [url];
  try {
    spawn(cmd, args, { stdio: 'ignore', detached: true }).unref();
  } catch {
    /* 開不了就請使用者自己貼網址 */
  }
}

async function main(): Promise<void> {
  const env = await getEnv();
  assertOAuthEnv(env);

  // 先讓 server 聽一個隨機埠，redirect_uri 才能帶上正確的埠。
  const { port, server, codePromise } = await new Promise<{
    port: number;
    server: http.Server;
    codePromise: Promise<string>;
  }>((resolve) => {
    let resolveCode!: (code: string) => void;
    let rejectCode!: (err: Error) => void;
    const codePromise = new Promise<string>((res, rej) => {
      resolveCode = res;
      rejectCode = rej;
    });

    const server = http.createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const code = url.searchParams.get('code');
      const error = url.searchParams.get('error');
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      if (code) {
        res.end('<h2>授權完成，可關閉此分頁回到終端機。</h2>');
        resolveCode(code);
      } else {
        res.end(`<h2>授權失敗：${error ?? 'unknown'}</h2>`);
        rejectCode(new Error(error ?? 'no code'));
      }
    });

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({ port, server, codePromise });
    });
  });

  const redirectUri = `http://127.0.0.1:${port}`;
  const oauth2 = new google.auth.OAuth2(env.oauthClientId, env.oauthClientSecret, redirectUri);
  const authUrl = oauth2.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent', // 強制回傳 refresh_token
    scope: SCOPES,
  });

  console.log('\n請在瀏覽器完成授權（若沒自動開啟，手動貼上以下網址）：\n');
  console.log(authUrl + '\n');
  openBrowser(authUrl);

  const code = await codePromise;
  server.close();

  const { tokens } = await oauth2.getToken(code);
  if (!tokens.refresh_token) {
    throw new Error('未取得 refresh_token。請到 Google 帳號的「第三方存取」移除本應用後重試（需 prompt=consent）。');
  }

  const tokenPath = path.resolve(ROOT, env.oauthTokenPath);
  await fs.writeFile(tokenPath, JSON.stringify(tokens, null, 2), 'utf8');
  console.log(`完成。token 已存到 ${path.relative(ROOT, tokenPath)}（請勿進版控）。`);
}

main().catch((err) => {
  console.error(err.message ?? err);
  process.exit(1);
});
