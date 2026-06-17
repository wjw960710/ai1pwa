# ai1pwa

一個 **Google Drive 驅動的離線 PWA 殼子**。首頁是主入口，列出各子應用的圖示與名稱，點擊即開啟對應應用。

## 為什麼是「空殼」？

殼子本身**不含任何子應用的程式碼**。它從 **Google Drive** 上讀取一份 `manifest.json`，裡面描述每個應用對應的單一 JS。進入某應用時，殼子才把該 JS 從 Drive 下載、交給 Service Worker 緩存以達成離線，然後執行它。

好處：

- 殼子只需部署一次到 GitHub Pages；之後**新增 / 更新應用只要重新發布 Drive 上的 JS + manifest**，不必重新部署殼子。
- 應用程式碼（Drive）與殼子載體（GH Pages）解耦，互不影響。

## 架構一覽

```
       ┌─────────────── GitHub Pages（gh-pages 分支）───────────────┐
       │  index.html（內聯殼子 JS/CSS）  +  sw.js                    │
       └───────────────────────────┬───────────────────────────────┘
                                    │ 讀取（API key，公開資料夾）
                                    ▼
       ┌──────────────────── Google Drive 資料夾 ───────────────────┐
       │  manifest.json   passwords.js   <其他 app>.js …            │
       └────────────────────────────────────────────────────────────┘

  使用者開啟殼子 → 輸入 Drive API Key + 資料夾 ID（緩存於 localStorage）
   → 載入 manifest → 渲染應用網格 → 點擊 → 下載 app JS（SW 緩存）→ 執行
```

- **每個應用 = 一個 JS**：html / css / script 都在該檔；外部依賴走 CDN。
- **離線**：SW 緩存殼子、app JS、Drive API 回應與 CDN 資源。資料一律存各裝置的 `localStorage`。
- **本地測試 = 同生產**：`pnpm menu dev` 只是靜態服務 build 後的 `dist/`（app 一樣從 Drive 載、資料一樣走 localStorage），無雙版本分歧；測試 vs 生產差別只在上傳/設定的 Drive 資料夾。
- **app 自帶帳密**：帳密以 KEY 加密成 seed 烤進 app JS（見下方「帳密 seed 同步流程」），明文與 KEY 都不進產物。

## 環境需求

- Node ≥ 20
- pnpm（`corepack enable` 或 `npm i -g pnpm`）

## 安裝

```bash
pnpm install
```

## 指令

所有腳本統一由互動選單 `pnpm menu` 調用（唯一的 package.json script）：開啟後 `↑/↓` 選擇、`Enter` 執行、`Esc/q` 離開；也可 `pnpm menu <name>` 直接執行。

| `pnpm menu <name>` | 說明 |
| --- | --- |
| `pnpm menu dev` | 本地伺服器（預設 http://localhost:5173）：內部以「測試模式」build（殼子從**專案目錄**載 app、不走 Drive）一次再靜態服務 `dist/`（無監看；改完程式碼重跑 `dev`）。 |
| `pnpm menu build` | 正式打包到 `dist/`（殼子從 **Drive** 載 app）：`index.html`、`sw.js`、`apps/<id>.js`、`manifest.json`（並把 `seed/<id>.json` 烤進 app JS）。要 upload/deploy 的就是這個。 |
| `pnpm menu auth` | 一次性 OAuth 登入（開瀏覽器授權），把 token 存到 `oauth-token.local.json`。 |
| `pnpm menu upload` | 把 `manifest.json` + 各 `apps/*.js` 上傳/更新到 Drive 資料夾（`driveFolderId`）。 |
| `pnpm menu deploy` | 建置後把殼子（`index.html` + `sw.js`）部署到 `gh-pages` 分支。 |
| `pnpm menu typecheck` | TypeScript 型別檢查。 |

> 注意：發布到 Drive 的子命令是 `upload`（不是 `publish`，以避免與 pnpm 內建的 `pnpm publish` 衝突）。
> 另有隱藏指令 `pnpm menu seed:set <app> <base64>`，由 app 的「複製 seed 指令」帶起，不在選單顯示。
> Drive 來源的 app/manifest 會快取在 localStorage：平時不打 Drive，按首頁「**更新 APP**」或改設定才重新拉取（省配額）。

## 設定（env.local.ts）

本地（Node 端）的 Drive 配置放在**根目錄**的 `env.local.ts`，**不進版控**（連同任何 `*.local.ts` / `*.local.json`）。

```bash
cp env.local.example.ts env.local.ts
# 編輯 env.local.ts 填入真實值
```

欄位見 `env.local.example.ts`：`driveFolderId`、`oauthClientId`、`oauthClientSecret`、`oauthTokenPath`、`ghPagesBranch`、`gitRemote`。

> 殼子在瀏覽器中讀取用的 **API Key 與資料夾 ID 是使用者在頁面上輸入**並緩存於 localStorage，不會打包進產物。`env.local.ts` 只服務本地的 auth / upload / deploy 腳本（`driveFolderId` = `upload` 目標）。本機測試走 `pnpm menu dev`（從專案目錄載 app，免 Drive、免設定）。

## Google Drive / OAuth 配置步驟

> **為什麼用 OAuth 而非 Service Account？** 個人 Google 帳號（一般 Gmail）下，Service Account 在「我的雲端硬碟」**沒有儲存配額**，無法上傳（會報 `File not found` / quota 錯誤）。OAuth 讓檔案歸**你本人**所有、用你的配額，是個人帳號唯一可行方式。（Service Account 僅適用 Google Workspace 的共用雲端硬碟。）

1. 到 [Google Cloud Console](https://console.cloud.google.com/) 建立專案 → 啟用 **Google Drive API**。
2. [API 與服務 → OAuth 同意畫面]：設為 **External**，並把你的 Google 帳號加入 **測試使用者**（Testing 狀態即可，不必送審）。
3. [API 與服務 → 憑證] → 建立 **OAuth 用戶端 ID** → 應用程式類型選 **桌面應用程式（Desktop app）** → 取得 **Client ID** 與 **Client Secret**。
4. 同頁再建立一把 **API key**（建議限制到 Drive API），給殼子讀取用。
5. 在 Google Drive 建立一個資料夾：
   - 設為「**知道連結者可檢視**」——殼子用 API key 讀取會用到。
   - 從資料夾 URL 末段複製 **資料夾 ID**。
6. 設定根目錄 `env.local.ts`（API key **不放這**，它由瀏覽器設定頁填）：
   ```ts
   export const envLocal = {
     driveFolderId: '1AbC...',        // 第 5 步的資料夾 ID（upload 目標）
     oauthClientId: '...apps.googleusercontent.com', // 第 3 步
     oauthClientSecret: 'GOCSPX-...',                // 第 3 步
   };
   ```
7. 一次性登入（開瀏覽器授權，token 存到 `oauth-token.local.json`，已 gitignore）：
   ```bash
   pnpm menu auth
   ```
8. 發布與部署：
   ```bash
   pnpm menu build && pnpm menu upload   # 用你的帳號上傳 app + manifest 到正式 Drive 資料夾
   pnpm menu deploy                      # 部署殼子到 gh-pages
   ```
9. 開啟 GH Pages 網址，於設定頁輸入「第 4 步的 API key」與「正式資料夾 ID」即可使用。

> **本機測試**：直接 `pnpm menu dev` → 開 http://localhost:5173。它以 `build:test` 讓殼子從**專案目錄**載 app，免 Drive、免設定、不撞配額（資料行為與生產相同，差別僅 app 來源）。

## 帳密 seed 同步流程（讓 app JS 自帶加密帳密）

資料平時只在各裝置的 `localStorage`。要讓「上傳的 app JS 自帶帳密」、在任何裝置輸入 KEY 即可檢視/編輯，靠 seed：

1. 在帳密 app 內新增/編輯帳密(都以 KEY 加密存 `localStorage`)。
2. 點「**複製 seed 指令**」→ 取得 `pnpm menu seed:set passwords <base64>`(內容是**密文整包**，KEY 不外洩)。
3. 在本機專案目錄執行該指令 → 寫進 `seed/passwords.json`(密文、進版控)。
4. `pnpm menu build && pnpm menu upload` → 加密快照即烤進 `passwords.js` 並上傳到 Drive。
5. 其他裝置開啟 → 載入該 app → 輸入 KEY 解鎖即可檢視/編輯。

## 新增一個應用

1. 建立 `src/apps/<id>/index.ts`，在檔尾掛上模組：
   ```ts
   import type { Host, AppModule } from '../../types.ts';
   const app: AppModule = {
     async mount(root, host) { /* 用 host.storage 做 CRUD，渲染到 root */ },
     unmount() { /* 選用：清理 */ },
   };
   (globalThis as any).__ai1app = app;
   ```
   - 自行注入 `<style>`、用 DOM API 建構 UI；外部依賴用 CDN `<script>`/`import`。
   - 持久化一律走 `host.storage`（`list/get/save/remove`）——底層一律 localStorage，應用無感。
2. 在 `apps.manifest.ts` 的陣列加一筆（`id` / `name` / `description` / `icon`(inline SVG) / `entry`）。
3. `pnpm menu build && pnpm menu upload` 發布。

## 專案結構

```
env.ts / env.local.ts     Node 端 Drive/OAuth 配置（根目錄；local 不進版控）
apps.manifest.ts          應用清單（single source of truth）
src/
  types.ts                殼子 ↔ 應用 共用型別契約
  shell/                  殼子：index.html / styles.css / main.ts / sw.ts / runtime/*
  apps/passwords/         範例：帳密管理器（單檔應用）
scripts/                  build / auth / publish / deploy / dev-server
dist/                     建置產物（不進版控）
dev-data/                 開發模式本地資料（不進版控）
```
