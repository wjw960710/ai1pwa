/**
 * Host API：殼子注入給每個應用的執行期能力。
 *
 * 持久化一律走 localStorage（本機測試與生產同一條路徑，無雙版本分歧）。
 * 應用本身無感於底層儲存；資料離開本機的方式是「app 匯出加密 seed → build 烤進 JS → 上傳 Drive」。
 */
import type { Host, HostStorage, DataRecord } from '../../types.ts';

const DATA_KEY = (app: string) => `app:${app}:data`;

function lsRead(app: string): DataRecord[] {
  try {
    const raw = localStorage.getItem(DATA_KEY(app));
    return raw ? (JSON.parse(raw) as DataRecord[]) : [];
  } catch {
    return [];
  }
}

function lsWrite(app: string, records: DataRecord[]): void {
  localStorage.setItem(DATA_KEY(app), JSON.stringify(records));
}

function createLocalStorageStorage(app: string): HostStorage {
  return {
    async list() {
      return lsRead(app);
    },
    async get(id) {
      return lsRead(app).find((r) => r.id === id);
    },
    async save(record) {
      const records = lsRead(app);
      const idx = records.findIndex((r) => r.id === record.id);
      if (idx >= 0) records[idx] = record;
      else records.push(record);
      lsWrite(app, records);
    },
    async remove(id) {
      lsWrite(
        app,
        lsRead(app).filter((r) => r.id !== id),
      );
    },
  };
}

export function createHost(appId: string): Host {
  return {
    appId,
    storage: createLocalStorageStorage(appId),
  };
}
