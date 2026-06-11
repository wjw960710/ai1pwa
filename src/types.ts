/**
 * 殼子 ↔ 應用之間共用的型別契約。
 * 同時被 Node 端（apps.manifest.ts / build）與瀏覽器端（shell / apps）引用。
 */

/** apps.manifest.ts 中描述一個應用的來源項目。 */
export interface AppSource {
  /** 應用唯一 id（也作為 Drive 上的 JS 檔名：`<id>.js`、dev-data 檔名：`<id>.json`）。 */
  id: string;
  /** 顯示名稱。 */
  name: string;
  /** 一句話描述。 */
  description: string;
  /** 主入口圖標：inline SVG 字串。 */
  icon: string;
  /** 來源進入點（相對專案根目錄），build 時打包成單一 JS。 */
  entry: string;
}

/** 發布到 Drive 的 manifest.json 內，每個應用的執行期項目。 */
export interface AppManifestEntry {
  id: string;
  name: string;
  description: string;
  icon: string;
  /** 對應的 JS 檔名（位於同一 Drive 資料夾）。 */
  js: string;
}

/** manifest.json 檔案結構。 */
export interface Manifest {
  version: number;
  generatedAt: string;
  apps: AppManifestEntry[];
}

/** 一筆持久化的資料記錄（各應用自由擴充欄位，但需有 id）。 */
export interface DataRecord {
  id: string;
  [key: string]: unknown;
}

/** 離線變更集中的單一操作。 */
export interface Change {
  /** 操作類型。 */
  op: 'save' | 'remove';
  /** 目標應用 id。 */
  app: string;
  /** 記錄 id。 */
  id: string;
  /** save 時的完整記錄內容（remove 時為 undefined）。 */
  data?: DataRecord;
  /** 時間戳（毫秒）。 */
  ts: number;
}

/** 可複製、可由 dev server 匯入的變更集。 */
export interface ChangeSet {
  version: number;
  exportedAt: string;
  changes: Change[];
}

/** 殼子注入給應用的儲存介面（dev=檔案 / prod=localStorage）。 */
export interface HostStorage {
  /** 列出某應用的所有記錄。 */
  list(): Promise<DataRecord[]>;
  /** 取得單筆。 */
  get(id: string): Promise<DataRecord | undefined>;
  /** 新增或更新一筆。 */
  save(record: DataRecord): Promise<void>;
  /** 刪除一筆。 */
  remove(id: string): Promise<void>;
}

/** 殼子注入給應用的 Host API。 */
export interface Host {
  /** 應用 id。 */
  appId: string;
  /** 是否在本地開發伺服器下執行。 */
  isDev: boolean;
  /** 統一的儲存介面（持久化位置由殼子決定）。 */
  storage: HostStorage;
  /**
   * 匯出目前累積的離線變更集（僅生產模式有意義；dev 模式回傳空集）。
   * 殼子會用它實作「複製改動」。
   */
  exportChanges(): Promise<ChangeSet>;
}

/** 每個應用 bundle 對外掛載的全域物件契約。 */
export interface AppModule {
  mount(root: HTMLElement, host: Host): void | Promise<void>;
  unmount?(): void;
}

declare global {
  interface Window {
    /** dev server 注入，標示目前處於本地開發伺服器。 */
    __DEV__?: boolean;
    /** 應用 bundle（IIFE）掛載點。 */
    __ai1app?: AppModule;
  }
}
