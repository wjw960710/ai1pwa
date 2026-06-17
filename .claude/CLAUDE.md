# CLAUDE.md — ai1pwa

給後續 Claude session 的專案約定。使用者文件見 `README.md`。

## 這是什麼

Google Drive 驅動的離線 PWA「殼子」。殼子（`index.html` + `sw.js`）部署到 GitHub Pages；
子應用的程式碼放在 **Google Drive** 上，由殼子在執行期下載、SW 緩存、執行。
全程 **Node + TypeScript**，用 **pnpm** 管理、**rolldown** 打包、**googleapis**（OAuth）發布到 Drive。

> 發布用 **OAuth（使用者授權）** 而非 Service Account：個人 Google 帳號下 SA 在「我的雲端硬碟」沒有配額無法上傳。OAuth 讓檔案歸使用者本人、用其配額。SA 僅適用 Workspace 共用雲端硬碟。

## 不可違反的核心約束

1. **入口只有一個 HTML + 一個 sw.js**。殼子的 JS/CSS 在 build 時**內聯進 `index.html`**；
   部署到 `gh-pages` 的只有 `index.html`、`sw.js`（外加 `.nojekyll`）。不要新增其他要上 GH Pages 的檔案。
2. **每個應用 = 一個 JS**。html/css/script 全在該檔（`src/apps/<id>/index.ts`），打包成單一 IIFE。
   外部依賴一律走 **CDN**（在 build 標 external + 設 globals），不要 bundle 進去也不要新增本地依賴檔。
3. **應用不直接碰持久化**。一律透過殼子注入的 `host.storage`（`list/get/save/remove`）。
   底層**一律 localStorage**（本機測試與生產同一條路徑，無雙版本分歧）—— 應用對此無感。
4. **本地檔不進版控**：`*.local.ts`、`*.local.json`（含 `oauth-token.local.json`）、`dist/`、`dev-data/`（已棄用）。
   **`seed/` 要進版控**（內容是密文）。改 `.gitignore` 前先確認。

## 執行模型（無 `isDev`/`__DEV__`/dev API）

- **app/manifest 來源（由 build 模式決定，封裝在 `src/shell/runtime/source.ts`）**：
  - **正式 `pnpm menu build`** → 從 **Drive** 載入（殼子用使用者在設定頁填的 API key + folderId）。
  - **`build --test`（`pnpm menu dev` 內部用，無獨立選單指令）** → 從**專案目錄**（本機靜態檔 `/manifest.json`、`/apps/<id>.js`）載入，不走 Drive。
  - 來源由 build 在 `index.html` 注入 `window.__AI1_SOURCE__`（`'local'`/`'drive'`）切換——走 window 全域而非 bundle 內常量，**否則會被打包器常數摺疊**。
- **Drive 配額保護**：Drive 來源的 manifest/app JS 會**快取在 localStorage**；平時讀快取**不打 Drive**，只有按首頁「**更新 APP**」或改設定（`clearSourceCache()`）才重新拉取。SW 也**略過 googleapis**（不背景 revalidate，否則每次載入都回打 Drive）。
- **資料**：一律 `localStorage['app:<id>:data']`（`src/shell/runtime/host.ts` 的 `createHost`，只有 localStorage 後端）。
- **本機測試**：`pnpm menu dev` = `build --test`（local 來源）+ 靜態服務 dist（`scripts/dev-server.ts`，無注入/無 API/無監看），免 Drive、免設定、不撞配額。
- **生產**：`pnpm menu build`（drive 來源）→ `pnpm menu upload`（推 app JS/manifest 到 `driveFolderId`）→ `pnpm menu deploy`（殼子上 gh-pages）。
- **seed（app 自帶的加密快照）**：唯一被烤進產物的東西。app 內「複製 seed 指令」匯出**密文整包** → 本機 `pnpm menu seed:set <app> <base64>` 寫進 `seed/<app>.json` → `build` 烤進 app JS。KEY 全程只在瀏覽器。`seed/` 內容是密文、進版控。

## 資料流 / 關鍵檔案

- `apps.manifest.ts` — 應用清單 single source of truth（`id/name/description/icon/entry`）。**新增應用改這裡**。
- `src/types.ts` — 殼子 ↔ 應用 共用型別契約（`Host`={appId,storage}、`AppModule`、`DataRecord`、`HostStorage`）。
  - 注意：資料記錄型別叫 **`DataRecord`**（不要命名為 `Record`，會遮蔽 TS 內建的 `Record<K,V>`）。
- `src/shell/main.ts` — 殼子啟動：SW 註冊、Drive 設定輸入/清緩存、「更新 APP」、載 manifest、應用網格、取得並 `mount` 應用。
  - 應用契約：app bundle 是 IIFE，掛 `window.__ai1app = { mount, unmount? }`；殼子用 blob `<script>` 執行後呼叫 `mount(root, host)`。
- `src/shell/runtime/source.ts` — **來源抽象**：`loadManifest`/`loadAppCode` 依 `isLocalSource` 切換「專案目錄 vs Drive」；Drive 結果存 localStorage 快取；`clearSourceCache()`。
- `src/shell/runtime/host.ts` — `createHost(appId)`：只有 localStorage 後端（`app:<id>:data`）。
- `src/shell/runtime/drive.ts` — Drive 唯讀（`files.list` 找檔 → `files.get?alt=media` 下載；`cache:'no-store'`）。
- `src/shell/sw.ts` — **略過 googleapis**（交給 app 層快取）；導覽 network-first 回退 `index.html`；其餘 stale-while-revalidate。改快取版本請更新 `CACHE`。
- `scripts/build.ts` — rolldown 打包殼子 + 各 app + 產 manifest。替換 `index.html` 的 `/* INLINE_CSS */`、`/* INLINE_JS */`、`%APP_SOURCE%`（來源模式）；app 的 `__AI1_SEED__` 哨兵以 `seed/<id>.json`（base64）取代。`--test` → local 來源。
- `scripts/seed.ts` — `seed:set <app> <base64>`：把 app 匯出的加密整包寫進 `seed/<app>.json`（密文，供 build 烤）。
- `scripts/auth.ts` — 一次性 OAuth 登入（loopback：起本機 server 當 redirect、開瀏覽器、接授權碼換 token），存到 `env.oauthTokenPath`。指令 **`pnpm menu auth`**。
- `scripts/publish.ts` — OAuth（refresh token）上傳/更新 Drive 檔到 `driveFolderId`。指令 **`pnpm menu upload`**；需先 `pnpm menu auth`。
- `scripts/deploy.ts` — 在暫存目錄建全新 git repo，force-push 殼子到 `gh-pages`（內部以 drive 來源 build）。
- `scripts/dev-server.ts` — 純靜態：`build:test`（local 來源）一次後以 http 服務 dist（無注入、無 API、無監看）。

## 指令

所有腳本統一由互動選單 `pnpm menu` 調用（**`menu` 是唯一的 package.json script**）；清單與各腳本的中文名稱/簡述定義在 `scripts/menu.ts` 的 `SCRIPTS`，實際以 `pnpm exec <cmd>` 執行。新增腳本：在 `scripts/menu.ts` 的 `SCRIPTS` 加一筆（不要再往 package.json 加 script）。

```bash
pnpm menu              # 開互動選單：↑/↓ 選擇、Enter 執行、Esc/q 離開
pnpm menu dev          # 本地伺服器（內部以 build --test=local 來源 + 靜態服務 dist；無監看、免 Drive）
pnpm menu build        # 正式打包 → dist/（drive 來源；含把 seed/<id>.json 烤進 app JS）
pnpm menu auth         # 一次性 OAuth 登入（產生 oauth-token.local.json）
pnpm menu upload       # 發布到 Drive 資料夾（driveFolderId）
pnpm menu deploy       # 部署殼子到 gh-pages
pnpm menu typecheck    # tsc --noEmit
# seed:set 為隱藏指令，由 app 的「複製 seed 指令」帶起：pnpm menu seed:set <app> <base64>
```

## 慣例 / 注意事項

- TS 設定 `verbatimModuleSyntax` + `allowImportingTsExtensions`：**import 要帶 `.ts` 副檔名**，型別用 `import type`。
- 所有 `scripts/*.ts` 以 `tsx` 執行（ESM）。
- 環境配置在**根目錄** `env.ts`（型別/預設）＋ `env.local.ts`（真實值，gitignore）。`env.ts` 用非字面量 specifier 動態載入 `env.local.ts`，所以 TS 不會型別檢查使用者的本地檔（缺檔/欄位不符都不影響 build）。**env 只服務 Node 端 upload/deploy，不烤進產物**；瀏覽器的 Drive API key/folderId 由使用者在設定頁填入 localStorage。
- 改動完成後跑 `pnpm menu typecheck` 與 `pnpm menu build` 驗證；要驗證 runtime 直接 `pnpm menu dev`（local 來源、免 Drive）開 http://localhost:5173。
- 殼子用 API key 讀取，意味著 **app JS 與 manifest 是公開可讀**（適合放程式碼）；帳密類機密以 KEY 加密成 seed 才烤入，明文與 KEY 都不進產物；使用者資料只存在本機 localStorage。
