/**
 * Google Drive 唯讀客戶端（瀏覽器端）。
 *
 * 只用 API key 讀取「公開（知道連結者可檢視）」資料夾中的檔案，
 * 因此資料夾須設為公開可讀。所有請求都會被 Service Worker 緩存以支援離線。
 */
import type { Manifest } from '../../types.ts';

const DRIVE_API = 'https://www.googleapis.com/drive/v3/files';

export interface DriveConfig {
  apiKey: string;
  folderId: string;
}

/** 在資料夾中以名稱尋找檔案，回傳檔案 id（找不到回傳 undefined）。 */
async function findFileId(cfg: DriveConfig, name: string): Promise<string | undefined> {
  const q = `'${cfg.folderId}' in parents and name = '${name}' and trashed = false`;
  const url = `${DRIVE_API}?q=${encodeURIComponent(q)}&fields=${encodeURIComponent(
    'files(id,name)',
  )}&key=${encodeURIComponent(cfg.apiKey)}`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Drive 列檔失敗（${res.status}）：請確認 API key 與資料夾是否公開可讀。`);
  }
  const data = (await res.json()) as { files?: Array<{ id: string; name: string }> };
  return data.files?.[0]?.id;
}

/** 下載檔案內容為文字。 */
async function downloadText(cfg: DriveConfig, fileId: string): Promise<string> {
  const url = `${DRIVE_API}/${encodeURIComponent(fileId)}?alt=media&key=${encodeURIComponent(
    cfg.apiKey,
  )}`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Drive 下載失敗（${res.status}）：${fileId}`);
  }
  return res.text();
}

/** 讀取資料夾中的 manifest.json。 */
export async function fetchManifest(cfg: DriveConfig): Promise<Manifest> {
  const id = await findFileId(cfg, 'manifest.json');
  if (!id) {
    throw new Error('在指定資料夾找不到 manifest.json，請先執行 pnpm menu build && pnpm menu upload。');
  }
  const text = await downloadText(cfg, id);
  return JSON.parse(text) as Manifest;
}

/** 讀取某個應用的 JS 原始碼字串。 */
export async function fetchAppCode(cfg: DriveConfig, jsFileName: string): Promise<string> {
  const id = await findFileId(cfg, jsFileName);
  if (!id) {
    throw new Error(`在指定資料夾找不到應用檔案：${jsFileName}`);
  }
  return downloadText(cfg, id);
}
