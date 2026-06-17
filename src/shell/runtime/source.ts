/**
 * App 來源抽象：build:test 走「專案目錄」(本機靜態檔)，否則走 Google Drive。
 *
 * Drive 來源再加一層 localStorage 快取：平時直接讀快取、**不打 Drive**，
 * 只有「更新 APP」或改設定時才呼叫 clearSourceCache() 使下次重新拉取——
 * 大幅降低對 Drive 的請求量，避免反覆載入撞配額。
 */
import type { Manifest, AppManifestEntry } from '../../types.ts';
import { fetchManifest, fetchAppCode, type DriveConfig } from './drive.ts';

// 來源模式由 build 在 index.html 注入 window.__AI1_SOURCE__（'local'=build:test / 'drive'=正式）。
// 走 window 全域而非模組內常量，是為了避免打包器把字面量比較常數摺疊（const 會被 inline 成固定 false）。
const SOURCE = (typeof window !== 'undefined' && window.__AI1_SOURCE__) || 'drive';
export const isLocalSource: boolean = SOURCE === 'local';

const C_MANIFEST = 'shell:cache:manifest';
const C_APP_PREFIX = 'shell:cache:app:';
const C_APP = (id: string): string => `${C_APP_PREFIX}${id}`;

function lsGet(k: string): string | null {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}

function lsSet(k: string, v: string): void {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* 容量滿 / 隱私模式：略過快取，下次照樣會重抓 */
  }
}

/** 清掉快取的 manifest 與所有 app JS（改設定 / 「更新 APP」時呼叫，使下次重新拉取）。 */
export function clearSourceCache(): void {
  try {
    for (const k of Object.keys(localStorage)) {
      if (k === C_MANIFEST || k.startsWith(C_APP_PREFIX)) localStorage.removeItem(k);
    }
  } catch {
    /* ignore */
  }
}

/** 載入 manifest：local 直抓專案目錄；drive 優先讀快取，沒有才打 Drive 並寫入快取。 */
export async function loadManifest(cfg: DriveConfig | null): Promise<Manifest> {
  if (isLocalSource) {
    const res = await fetch('/manifest.json', { cache: 'no-store' });
    if (!res.ok) throw new Error(`讀取 manifest 失敗（${res.status}）`);
    return (await res.json()) as Manifest;
  }
  const cached = lsGet(C_MANIFEST);
  if (cached) return JSON.parse(cached) as Manifest;
  const m = await fetchManifest(cfg!);
  lsSet(C_MANIFEST, JSON.stringify(m));
  return m;
}

/** 載入某 app 的 JS：local 直抓 /apps/<js>；drive 優先讀快取，沒有才打 Drive 並寫入快取。 */
export async function loadAppCode(cfg: DriveConfig | null, app: AppManifestEntry): Promise<string> {
  if (isLocalSource) {
    const res = await fetch(`/apps/${app.js}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`讀取應用失敗（${res.status}）`);
    return res.text();
  }
  const cached = lsGet(C_APP(app.id));
  if (cached !== null) return cached;
  const code = await fetchAppCode(cfg!, app.js);
  lsSet(C_APP(app.id), code);
  return code;
}
