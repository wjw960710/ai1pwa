/**
 * Host API：殼子注入給每個應用的執行期能力。
 *
 * 持久化位置由「是否開發模式」決定，應用本身無感：
 *  - 生產（GH Pages / 離線）：讀寫 localStorage，並把每次變更記入 change log，
 *    供使用者「複製改動」後在電腦上用 dev server 匯入。
 *  - 開發（dev server）：直接透過 HTTP API 讀寫 dev-data/<app>.json 本地檔，
 *    不寫 localStorage、不記 change log。
 */
import type { Change, ChangeSet, Host, HostStorage, DataRecord } from '../../types.ts';

const DATA_KEY = (app: string) => `app:${app}:data`;
const CHANGES_KEY = (app: string) => `app:${app}:changes`;

/* ----------------------------- 生產：localStorage ----------------------------- */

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

function lsAppendChange(app: string, change: Change): void {
  const raw = localStorage.getItem(CHANGES_KEY(app));
  const changes = raw ? (JSON.parse(raw) as Change[]) : [];
  changes.push(change);
  localStorage.setItem(CHANGES_KEY(app), JSON.stringify(changes));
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
      lsAppendChange(app, { op: 'save', app, id: record.id, data: record, ts: Date.now() });
    },
    async remove(id) {
      const records = lsRead(app).filter((r) => r.id !== id);
      lsWrite(app, records);
      lsAppendChange(app, { op: 'remove', app, id, ts: Date.now() });
    },
  };
}

/* ------------------------------- 開發：檔案 API ------------------------------- */

function createDevStorage(app: string): HostStorage {
  const url = `/api/data/${encodeURIComponent(app)}`;
  let cache: DataRecord[] | null = null;

  async function load(): Promise<DataRecord[]> {
    if (cache) return cache;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`讀取 dev 資料失敗（${res.status}）`);
    cache = (await res.json()) as DataRecord[];
    return cache;
  }

  async function flush(records: DataRecord[]): Promise<void> {
    cache = records;
    const res = await fetch(url, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(records),
    });
    if (!res.ok) throw new Error(`寫入 dev 資料失敗（${res.status}）`);
  }

  return {
    async list() {
      return [...(await load())];
    },
    async get(id) {
      return (await load()).find((r) => r.id === id);
    },
    async save(record) {
      const records = [...(await load())];
      const idx = records.findIndex((r) => r.id === record.id);
      if (idx >= 0) records[idx] = record;
      else records.push(record);
      await flush(records);
    },
    async remove(id) {
      await flush((await load()).filter((r) => r.id !== id));
    },
  };
}

/* --------------------------------- 工廠函式 --------------------------------- */

export function createHost(appId: string, isDev: boolean): Host {
  const storage = isDev ? createDevStorage(appId) : createLocalStorageStorage(appId);
  return {
    appId,
    isDev,
    storage,
    async exportChanges(): Promise<ChangeSet> {
      const raw = isDev ? null : localStorage.getItem(CHANGES_KEY(appId));
      const changes = raw ? (JSON.parse(raw) as Change[]) : [];
      return {
        version: 1,
        exportedAt: new Date().toISOString(),
        changes,
      };
    },
  };
}

/** 清除某應用累積的 change log（複製成功後可呼叫）。 */
export function clearChanges(appId: string): void {
  localStorage.removeItem(CHANGES_KEY(appId));
}
