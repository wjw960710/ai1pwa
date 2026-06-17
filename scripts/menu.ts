/**
 * 統一腳本入口（互動選單）。專案唯一的 package.json script。
 *
 * 用法：
 *   pnpm menu            開啟互動介面：↑/↓ 選擇、Enter 執行、Esc/q 離開
 *   pnpm menu <name>     直接執行對應腳本（如 pnpm menu build）
 *
 * 所有專案腳本（dev/build/auth/upload/deploy/typecheck）都在下方 SCRIPTS 定義，
 * 不再各自登錄為 package.json script——一律經本選單以 `pnpm exec <cmd>` 執行。
 *
 * 零相依：互動介面以 stdin raw mode + ANSI 自繪，不引入任何 TUI 套件。
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(import.meta.url), '../..');

interface ScriptItem {
  /** 子命令名稱（script_name）。 */
  name: string;
  /** 中文腳本名稱。 */
  label: string;
  /** 中文腳本簡述。 */
  desc: string;
  /** 實際執行的命令（經 `pnpm exec` 帶起，沿用本機 node_modules/.bin）。 */
  cmd: string[];
  /** 不顯示在互動清單（僅供帶參數直接呼叫，如 seed:set）。 */
  hidden?: boolean;
}

/** 專案所有腳本（單一來源）。新增腳本：在此加一筆即可。 */
const SCRIPTS: ScriptItem[] = [
  {
    name: 'dev',
    label: '本地伺服器',
    desc: '以 build:test（殼子從專案目錄載 app、免 Drive）build 一次，再 http 服務 dist；無監看。',
    cmd: ['tsx', 'scripts/dev-server.ts'],
  },
  {
    name: 'build',
    label: '打包',
    desc: '打包到 dist/（殼子從 Drive 載 app）；烤入 seed/<id>.json。要 upload/deploy 的就是這個。',
    cmd: ['tsx', 'scripts/build.ts'],
  },
  {
    name: 'auth',
    label: 'OAuth 登入',
    desc: '一次性 Google 授權，產生 oauth-token.local.json（upload 前需先跑一次）。',
    cmd: ['tsx', 'scripts/auth.ts'],
  },
  {
    name: 'upload',
    label: '發布到 Drive',
    desc: '以 OAuth 把 manifest 與各 app JS 上傳/更新到 Drive 資料夾（driveFolderId）。需先 pnpm menu build。',
    cmd: ['tsx', 'scripts/publish.ts'],
  },
  {
    name: 'deploy',
    label: '部署殼子',
    desc: '把殼子 index.html + sw.js force-push 到 gh-pages 分支。',
    cmd: ['tsx', 'scripts/deploy.ts'],
  },
  {
    name: 'typecheck',
    label: '型別檢查',
    desc: '執行 tsc --noEmit，只檢查不產出檔案。',
    cmd: ['tsc', '--noEmit'],
  },
  {
    name: 'seed:set',
    label: '寫入 seed',
    desc: 'pnpm menu seed:set <app> <base64>：把 app 匯出的加密整包寫進 seed/<app>.json（由「複製 seed 指令」帶起）。',
    cmd: ['tsx', 'scripts/seed.ts'],
    hidden: true,
  },
];

/* ------------------------------- 顯示寬度（CJK 計 2） ------------------------------- */

function charWidth(cp: number): number {
  if (
    cp >= 0x1100 &&
    (cp <= 0x115f || // Hangul Jamo
      cp === 0x2329 ||
      cp === 0x232a ||
      (cp >= 0x2e80 && cp <= 0xa4cf && cp !== 0x303f) || // CJK 系
      (cp >= 0xac00 && cp <= 0xd7a3) || // 韓文音節
      (cp >= 0xf900 && cp <= 0xfaff) || // CJK 相容表意
      (cp >= 0xfe30 && cp <= 0xfe4f) || // CJK 相容形式
      (cp >= 0xff00 && cp <= 0xff60) || // 全形
      (cp >= 0xffe0 && cp <= 0xffe6) ||
      (cp >= 0x20000 && cp <= 0x3fffd))
  ) {
    return 2;
  }
  return 1;
}

function strWidth(s: string): number {
  let w = 0;
  for (const ch of s) w += charWidth(ch.codePointAt(0)!);
  return w;
}

function padEndW(s: string, target: number): string {
  const w = strWidth(s);
  return w >= target ? s : s + ' '.repeat(target - w);
}

function truncW(s: string, max: number): string {
  let w = 0;
  let out = '';
  for (const ch of s) {
    const cw = charWidth(ch.codePointAt(0)!);
    if (w + cw > max) return `${out}…`;
    w += cw;
    out += ch;
  }
  return out;
}

/* ------------------------------- 執行腳本 ------------------------------- */

function runScript(item: ScriptItem, extraArgs: string[] = []): never {
  process.stdout.write(`\x1b[36m▶ pnpm menu ${[item.name, ...extraArgs].join(' ')}\x1b[0m\n\n`);
  const res = spawnSync('pnpm', ['exec', ...item.cmd, ...extraArgs], {
    stdio: 'inherit',
    cwd: ROOT,
    shell: process.platform === 'win32', // Windows 需經 shell 解析 pnpm.cmd
  });
  process.exit(res.status ?? 0);
}

/* ------------------------------- 互動選單 ------------------------------- */

const ESC = '\x1b';
const out = (s: string): void => void process.stdout.write(s);

function interactive(): void {
  const visible = SCRIPTS.filter((s) => !s.hidden);

  // 非 TTY（管線 / 重導向）：印出清單後結束，不進入 raw mode。
  if (!process.stdin.isTTY) {
    out('可用腳本：\n');
    for (const s of visible) out(`  ${padEndW(s.name, 12)} ${s.label} — ${s.desc}\n`);
    out('\n互動選單需在終端機（TTY）執行；或用 pnpm menu <name> 直接執行。\n');
    process.exit(0);
  }

  const nameW = Math.max(...visible.map((s) => s.name.length), 4);
  const labelW = Math.max(...visible.map((s) => strWidth(s.label)), 6);
  let idx = 0;

  const restore = (): void => {
    process.stdin.setRawMode(false);
    process.stdin.pause();
    process.stdin.removeListener('data', onKey);
    out('\x1b[?25h'); // 顯示游標
  };

  const row = (s: ScriptItem, selected: boolean): string => {
    const cols = process.stdout.columns ?? 80;
    const head = `${padEndW(s.name, nameW)}  ${padEndW(s.label, labelW)}  `;
    const descMax = Math.max(8, cols - strWidth(head) - 6);
    const desc = truncW(s.desc, descMax);
    if (selected) {
      // 反白整列。
      return `  \x1b[7m❯ ${head}${desc} \x1b[0m`;
    }
    return `    \x1b[36m${padEndW(s.name, nameW)}\x1b[0m  \x1b[1m${padEndW(s.label, labelW)}\x1b[0m  \x1b[90m${desc}\x1b[0m`;
  };

  const render = (): void => {
    const lines = ['', '  選擇要執行的腳本：', ''];
    visible.forEach((s, i) => lines.push(row(s, i === idx)));
    lines.push('', '  \x1b[90m↑/↓ 移動 · Enter 執行 · Esc/q 離開\x1b[0m');
    out(`\x1b[2J\x1b[3J\x1b[H${lines.join('\r\n')}\r\n`);
  };

  const onKey = (key: string): void => {
    if (key === '\u0003' || key === ESC || key === 'q' || key === 'Q') {
      // Ctrl-C / Esc / q：離開。
      restore();
      out('\x1b[2J\x1b[3J\x1b[H');
      process.exit(0);
    } else if (key === '\r' || key === '\n') {
      restore();
      out('\x1b[2J\x1b[3J\x1b[H');
      runScript(visible[idx]);
    } else if (key === '\x1b[A' || key === '\x1bOA' || key === 'k') {
      idx = (idx - 1 + visible.length) % visible.length;
      render();
    } else if (key === '\x1b[B' || key === '\x1bOB' || key === 'j') {
      idx = (idx + 1) % visible.length;
      render();
    }
  };

  out('\x1b[?25l'); // 隱藏游標
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', onKey);
  render();
}

/* ------------------------------- 進入點 ------------------------------- */

function main(): void {
  const arg = process.argv[2];

  if (arg) {
    const found = SCRIPTS.find((s) => s.name === arg);
    if (!found) {
      const names = SCRIPTS.filter((s) => !s.hidden).map((s) => s.name);
      process.stderr.write(`未知腳本：${arg}\n可用：${names.join(', ')}\n`);
      process.exit(1);
    }
    runScript(found, process.argv.slice(3)); // 轉發後續參數（如 seed:set <app> <base64>）
  }

  interactive();
}

main();
