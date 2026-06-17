/**
 * 本地靜態伺服器。
 *
 * 只負責：以 `build:test`（殼子改從本機專案目錄載 app，不走 Drive、不撞配額）build 一次，
 * 再以 http 服務 `dist/`（避免 file:// 導致 SW/PWA 失效）。
 * 資料一樣走 localStorage；本伺服器不注入旗標、不提供資料 API、不監看重建。
 *
 * 開 http://localhost:5173 即可測試，免 Drive、免設定。
 */
import http from 'node:http';
import { execSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(import.meta.url), '../..');
const DIST = path.join(ROOT, 'dist');
const PORT = Number(process.env.PORT ?? 5173);

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

function build(): void {
  console.log('建置中…（--test：殼子從本機專案目錄載 app，不走 Drive）');
  execSync('pnpm exec tsx scripts/build.ts --test', { cwd: ROOT, stdio: 'inherit' });
}

async function serveStatic(res: http.ServerResponse, urlPath: string): Promise<void> {
  const rel = urlPath === '/' ? '/index.html' : urlPath;
  const filePath = path.join(DIST, rel);
  if (!filePath.startsWith(DIST)) {
    res.writeHead(403);
    res.end('forbidden');
    return;
  }
  try {
    const buf = await fs.readFile(filePath);
    res.writeHead(200, { 'content-type': MIME[path.extname(filePath)] ?? 'application/octet-stream' });
    res.end(buf);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(`not found: ${rel}`);
  }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
  void serveStatic(res, url.pathname);
});

build();

server.listen(PORT, () => {
  console.log(`\n  ai1pwa 本地伺服器 → http://localhost:${PORT}\n  (改完程式碼請重跑 pnpm menu build 後再重啟此伺服器)\n`);
});
