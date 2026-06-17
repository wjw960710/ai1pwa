/**
 * 殼子啟動程式。build 時打包成 IIFE 並內聯進 index.html。
 *
 * 流程：
 *  1. 註冊 Service Worker。
 *  2. 取得 Drive 設定（使用者在設定頁輸入並存 localStorage；build:test 則改走專案目錄、免設定）。
 *  3. 載入 manifest → 渲染主入口應用網格。
 *  4. 點擊應用 → 取得其單一 JS（Drive 來源走 localStorage 快取，只有「更新 APP」/改設定才重抓）→ eval → mount。
 */
import type { Manifest, AppManifestEntry, AppModule } from '../types.ts';
import { type DriveConfig } from './runtime/drive.ts';
import { loadManifest, loadAppCode, clearSourceCache, isLocalSource } from './runtime/source.ts';
import { createHost } from './runtime/host.ts';

const LS_API_KEY = 'shell:driveApiKey';
const LS_FOLDER_ID = 'shell:driveFolderId';

let appEl: HTMLElement;

/* --------------------------------- 工具 --------------------------------- */

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & { html?: string } = {},
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  const { html, ...rest } = props;
  Object.assign(el, rest);
  if (html !== undefined) el.innerHTML = html;
  for (const c of children) el.append(c);
  return el;
}

function getDriveConfig(): DriveConfig | null {
  const apiKey = localStorage.getItem(LS_API_KEY) ?? '';
  const folderId = localStorage.getItem(LS_FOLDER_ID) ?? '';
  return apiKey && folderId ? { apiKey, folderId } : null;
}

/* ------------------------------- 畫面：設定 ------------------------------- */

function renderConfigScreen(): void {
  const apiInput = h('input', {
    type: 'text',
    className: 'field',
    placeholder: 'Google Drive API Key',
    value: localStorage.getItem(LS_API_KEY) ?? '',
  });
  const folderInput = h('input', {
    type: 'text',
    className: 'field',
    placeholder: 'Drive 資料夾 ID',
    value: localStorage.getItem(LS_FOLDER_ID) ?? '',
  });
  const save = h('button', { className: 'btn primary', textContent: '儲存並載入' });
  save.addEventListener('click', () => {
    const apiKey = apiInput.value.trim();
    const folderId = folderInput.value.trim();
    if (!apiKey || !folderId) {
      alert('請輸入 API Key 與資料夾 ID');
      return;
    }
    localStorage.setItem(LS_API_KEY, apiKey);
    localStorage.setItem(LS_FOLDER_ID, folderId);
    clearSourceCache(); // 設定變了 → 丟掉舊快取，下次 boot 重新拉取
    void boot();
  });

  appEl.replaceChildren(
    h('section', { className: 'card' }, [
      h('h1', { textContent: 'ai1pwa 設定' }),
      h('p', {
        className: 'muted',
        textContent: '輸入 Google Drive API Key 與資料夾 ID。設定會緩存在本機。',
      }),
      apiInput,
      folderInput,
      save,
    ]),
  );
}

/* ------------------------------- 畫面：首頁 ------------------------------- */

function renderHome(manifest: Manifest): void {
  const grid = h('div', { className: 'grid' });
  for (const app of manifest.apps) {
    const tile = h('button', { className: 'tile' }, [
      h('div', { className: 'tile-icon', html: app.icon }),
      h('div', { className: 'tile-name', textContent: app.name }),
      h('div', { className: 'tile-desc', textContent: app.description }),
    ]);
    tile.addEventListener('click', () => void openApp(app));
    grid.append(tile);
  }
  if (!manifest.apps.length) {
    grid.append(h('p', { className: 'muted', textContent: '尚無應用。' }));
  }

  appEl.replaceChildren(renderHeader(false), grid);
}

function renderHeader(inApp: boolean, app?: AppManifestEntry): HTMLElement {
  const left = inApp
    ? (() => {
        const back = h('button', { className: 'btn ghost', textContent: '← 返回' });
        back.addEventListener('click', () => void boot());
        return back;
      })()
    : h('div', { className: 'brand', textContent: 'ai1pwa' });

  const right = h('div', { className: 'header-actions' });

  if (!inApp) {
    // 更新 APP：只有按下它（或改設定）才會重新向 Drive 拉取，平時都吃 localStorage 快取，省配額。
    if (!isLocalSource) {
      const update = h('button', { className: 'btn ghost', textContent: '更新 APP' });
      update.addEventListener('click', () => void updateApps());
      right.append(update);
    }

    const settings = h('button', { className: 'btn ghost', textContent: '設定' });
    settings.addEventListener('click', renderConfigScreen);
    right.append(settings);

    const clear = h('button', { className: 'btn ghost danger', textContent: '清除緩存' });
    clear.addEventListener('click', () => void clearCache());
    right.append(clear);
  }

  const title = h('div', { className: 'header-title', textContent: app?.name ?? '' });
  return h('header', { className: 'app-header' }, [left, title, right]);
}

/* ------------------------------- 應用載入 ------------------------------- */

async function openApp(app: AppManifestEntry): Promise<void> {
  appEl.replaceChildren(
    renderHeader(true, app),
    h('div', { className: 'loading', textContent: '載入中…' }),
  );

  let code: string;
  try {
    code = await loadAppCode(getDriveConfig(), app);
  } catch (err) {
    return showError(`載入應用失敗：${(err as Error).message}`);
  }

  // 卸載前一個應用。
  window.__ai1app?.unmount?.();
  window.__ai1app = undefined;

  // 以 blob script 在全域作用域執行 IIFE，使其掛上 window.__ai1app。
  await new Promise<void>((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    const s = document.createElement('script');
    s.src = url;
    s.onload = () => {
      URL.revokeObjectURL(url);
      resolve();
    };
    s.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('應用腳本執行失敗'));
    };
    document.head.append(s);
  }).catch((err) => showError((err as Error).message));

  const mod = window.__ai1app as AppModule | undefined;
  if (!mod?.mount) {
    return showError('應用未正確匯出 mount（應設定 window.__ai1app）。');
  }

  const root = h('main', { className: 'app-root' });
  appEl.replaceChildren(renderHeader(true, app), root);

  try {
    await mod.mount(root, createHost(app.id));
  } catch (err) {
    showError(`應用執行錯誤：${(err as Error).message}`);
  }
}

/* ------------------------------- 緩存控制 ------------------------------- */

// 更新 APP：丟掉快取的 manifest + app JS，重新向 Drive 拉一次最新版本。
async function updateApps(): Promise<void> {
  clearSourceCache();
  await boot();
}

async function clearCache(): Promise<void> {
  if (!confirm('將清除 Drive 設定、Service Worker 緩存並重新載入。確定？')) return;
  localStorage.removeItem(LS_API_KEY);
  localStorage.removeItem(LS_FOLDER_ID);
  clearSourceCache();
  if ('caches' in window) {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
  }
  if ('serviceWorker' in navigator) {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.map((r) => r.unregister()));
  }
  location.reload();
}

/* -------------------------------- 錯誤畫面 -------------------------------- */

function showError(message: string): void {
  appEl.replaceChildren(
    renderHeader(false),
    h('section', { className: 'card error' }, [
      h('h2', { textContent: '發生錯誤' }),
      h('p', { textContent: message }),
    ]),
  );
}

/* --------------------------------- 啟動 --------------------------------- */

async function boot(): Promise<void> {
  // Drive 來源缺設定 → 導向設定畫面；build:test（本機專案目錄來源）免設定。
  if (!isLocalSource && !getDriveConfig()) {
    renderConfigScreen();
    return;
  }
  appEl.replaceChildren(h('div', { className: 'loading', textContent: '載入中…' }));
  try {
    const manifest = await loadManifest(getDriveConfig());
    renderHome(manifest);
  } catch (err) {
    showError(`載入 manifest 失敗：${(err as Error).message}`);
  }
}

function registerSW(): void {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        /* 註冊失敗不阻斷使用 */
      });
    });
  }
}

function start(): void {
  appEl = document.getElementById('app')!;
  registerSW();
  void boot();
}

start();
