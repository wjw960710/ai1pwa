/**
 * 本地開發伺服器。
 *
 * 用意：本地操作不走 localStorage，而是直接讀寫 dev-data/<app>.json 本地檔
 * （不進版控），方便用真實檔案開發、也可匯入離線時複製出的 change-set。
 *
 * - 注入 window.__DEV__=true，讓殼子/應用判定為開發模式。
 * - 從 dist 服務殼子與各 app JS（啟動時建置一次，並監看原始碼變更自動重建）。
 * - API：
 *     GET  /api/data/:app   讀取記錄陣列
 *     PUT  /api/data/:app   覆寫記錄陣列
 *     POST /api/import      匯入 change-set 套用到本地檔
 */
import http from 'node:http';
import { execSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import fss from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ChangeSet, DataRecord } from '../src/types.ts';

const ROOT = path.resolve(fileURLToPath(import.meta.url), '../..');
const DIST = path.join(ROOT, 'dist');
const DATA_DIR = path.join(ROOT, 'dev-data');
const PORT = Number(process.env.PORT ?? 5173);

const MIME: Record<string, string> & { [k: string]: string } = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

function build(): void {
  console.log('建置中…');
  execSync('pnpm build', { cwd: ROOT, stdio: 'inherit' });
}

/* -------------------------------- dev-data -------------------------------- */

function dataFile(app: string): string {
  // 防止路徑穿越。
  const safe = app.replace(/[^a-z0-9_-]/gi, '');
  return path.join(DATA_DIR, `${safe}.json`);
}

async function readData(app: string): Promise<DataRecord[]> {
  try {
    return JSON.parse(await fs.readFile(dataFile(app), 'utf8')) as DataRecord[];
  } catch {
    return [];
  }
}

async function writeData(app: string, records: DataRecord[]): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(dataFile(app), JSON.stringify(records, null, 2), 'utf8');
}

async function applyChangeSet(set: ChangeSet): Promise<number> {
  const byApp = new Map<string, DataRecord[]>();
  const load = async (app: string) => {
    if (!byApp.has(app)) byApp.set(app, await readData(app));
    return byApp.get(app)!;
  };
  for (const c of set.changes) {
    const list = await load(c.app);
    const idx = list.findIndex((r) => r.id === c.id);
    if (c.op === 'remove') {
      if (idx >= 0) list.splice(idx, 1);
    } else if (c.data) {
      if (idx >= 0) list[idx] = c.data;
      else list.push(c.data);
    }
  }
  for (const [app, list] of byApp) await writeData(app, list);
  return set.changes.length;
}

/* -------------------------------- helpers -------------------------------- */

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function json(res: http.ServerResponse, code: number, body: unknown): void {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

async function serveStatic(res: http.ServerResponse, urlPath: string): Promise<void> {
  let rel = urlPath === '/' ? '/index.html' : urlPath;
  const filePath = path.join(DIST, rel);
  if (!filePath.startsWith(DIST)) return void json(res, 403, { error: 'forbidden' });

  try {
    let buf = await fs.readFile(filePath);
    const ext = path.extname(filePath);
    // index.html：注入 __DEV__ 旗標。
    if (ext === '.html') {
      buf = Buffer.from(
        buf.toString('utf8').replace('<body>', '<body>\n    <script>window.__DEV__=true;</script>'),
      );
    }
    res.writeHead(200, { 'content-type': MIME[ext] ?? 'application/octet-stream' });
    res.end(buf);
  } catch {
    json(res, 404, { error: 'not found', path: rel });
  }
}

/* --------------------------------- server --------------------------------- */

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
    const p = url.pathname;

    // 資料 API
    const dataMatch = p.match(/^\/api\/data\/([^/]+)$/);
    if (dataMatch) {
      const app = decodeURIComponent(dataMatch[1]);
      if (req.method === 'GET') return void json(res, 200, await readData(app));
      if (req.method === 'PUT') {
        const records = JSON.parse(await readBody(req)) as DataRecord[];
        await writeData(app, records);
        return void json(res, 200, { ok: true, count: records.length });
      }
      return void json(res, 405, { error: 'method not allowed' });
    }

    // 匯入 change-set
    if (p === '/api/import' && req.method === 'POST') {
      const set = JSON.parse(await readBody(req)) as ChangeSet;
      const n = await applyChangeSet(set);
      console.log(`匯入 ${n} 筆改動`);
      return void json(res, 200, { ok: true, applied: n });
    }

    // 靜態資源
    return void (await serveStatic(res, p));
  } catch (err) {
    json(res, 500, { error: (err as Error).message });
  }
});

/* ------------------------------- 啟動 + 監看 ------------------------------- */

build();

let rebuildTimer: NodeJS.Timeout | null = null;
function scheduleRebuild(): void {
  if (rebuildTimer) clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(() => {
    try {
      build();
      console.log('已重建。重新整理瀏覽器即可。');
    } catch {
      /* build 已輸出錯誤 */
    }
  }, 200);
}
fss.watch(path.join(ROOT, 'src'), { recursive: true }, scheduleRebuild);
fss.watch(ROOT, { recursive: false }, (_e, file) => {
  if (file === 'apps.manifest.ts') scheduleRebuild();
});

server.listen(PORT, () => {
  console.log(`\n  ai1pwa dev → http://localhost:${PORT}\n  資料目錄：dev-data/（直接讀寫本地檔）\n`);
});
