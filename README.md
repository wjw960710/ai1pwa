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
- **離線**：SW 緩存殼子、app JS、Drive API 回應與 CDN 資源。離線時改動只進 `localStorage`，並可「複製改動」匯出 JSON change-set。
- **本地開發**：用開發伺服器，改動**不**進 localStorage，而是直接讀寫 `dev-data/<app>.json`（不進版控）；也可把離線複製出的 change-set 匯入。

## 環境需求

- Node ≥ 20
- pnpm（`corepack enable` 或 `npm i -g pnpm`）

## 安裝

```bash
pnpm install
```

## 指令

| 指令 | 說明 |
| --- | --- |
| `pnpm dev` | 啟動本地開發伺服器（預設 http://localhost:5173）。會先建置一次，並監看 `src/` 自動重建。 |
| `pnpm build` | 用 rolldown 打包到 `dist/`：`index.html`、`sw.js`、`apps/<id>.js`、`manifest.json`。 |
| `pnpm auth` | 一次性 OAuth 登入（開瀏覽器授權），把 token 存到 `oauth-token.local.json`。 |
| `pnpm upload` | 用你的 Google 帳號（OAuth）把 `manifest.json` + 各 `apps/*.js` 上傳/更新到 Drive 資料夾。 |
| `pnpm deploy` | 建置後把殼子（`index.html` + `sw.js`）部署到 `gh-pages` 分支。 |
| `pnpm typecheck` | TypeScript 型別檢查。 |

> 注意：發布到 Drive 的指令是 `pnpm upload`（不是 `publish`，以避免與 pnpm 內建的 `pnpm publish` 衝突）。

## 設定（env.local.ts）

本地（Node 端）的 Drive 配置放在**根目錄**的 `env.local.ts`，**不進版控**（連同任何 `*.local.ts` / `*.local.json`）。

```bash
cp env.local.example.ts env.local.ts
# 編輯 env.local.ts 填入真實值
```

欄位見 `env.local.example.ts`：`driveApiKey`、`driveFolderId`、`oauthClientId`、`oauthClientSecret`、`oauthTokenPath`、`ghPagesBranch`、`gitRemote`。

> 殼子在瀏覽器中讀取用的 API Key 與資料夾 ID 是**使用者在頁面上輸入**並緩存於 localStorage，不會打包進產物。`env.local.ts` 僅供本地的 build / auth / upload / deploy 腳本使用。

## Google Drive / OAuth 配置步驟

> **為什麼用 OAuth 而非 Service Account？** 個人 Google 帳號（一般 Gmail）下，Service Account 在「我的雲端硬碟」**沒有儲存配額**，無法上傳（會報 `File not found` / quota 錯誤）。OAuth 讓檔案歸**你本人**所有、用你的配額，是個人帳號唯一可行方式。（Service Account 僅適用 Google Workspace 的共用雲端硬碟。）

1. 到 [Google Cloud Console](https://console.cloud.google.com/) 建立專案 → 啟用 **Google Drive API**。
2. [API 與服務 → OAuth 同意畫面]：設為 **External**，並把你的 Google 帳號加入 **測試使用者**（Testing 狀態即可，不必送審）。
3. [API 與服務 → 憑證] → 建立 **OAuth 用戶端 ID** → 應用程式類型選 **桌面應用程式（Desktop app）** → 取得 **Client ID** 與 **Client Secret**。
4. 同頁再建立一把 **API key**（建議限制到 Drive API），給殼子讀取用。
5. 在 Google Drive 建立一個資料夾：
   - 設為「**知道連結者可檢視**」——殼子用 API key 讀取會用到。
   - 從資料夾 URL 末段複製 **資料夾 ID**。
6. 設定根目錄 `env.local.ts`：
   ```ts
   export const envLocal = {
     driveApiKey: 'AIza...',          // 第 4 步的 API key
     driveFolderId: '1AbC...',        // 第 5 步的資料夾 ID
     oauthClientId: '...apps.googleusercontent.com', // 第 3 步
     oauthClientSecret: 'GOCSPX-...',                // 第 3 步
   };
   ```
7. 一次性登入（開瀏覽器授權，token 存到 `oauth-token.local.json`，已 gitignore）：
   ```bash
   pnpm auth
   ```
8. 發布與部署：
   ```bash
   pnpm build && pnpm upload   # 用你的帳號上傳 app + manifest 到 Drive
   pnpm deploy                 # 部署殼子到 gh-pages
   ```
9. 開啟 GH Pages 網址，輸入「同一把 API key」與「資料夾 ID」即可使用。

## 離線改動 → 匯入流程

1. 生產／離線下對資料的每次變更都記在 `localStorage` 的 change log。
2. 在應用內點「**複製改動**」→ 取得 JSON change-set（複製到剪貼簿）。
3. 在電腦上 `pnpm dev` 啟動開發伺服器，把 change-set POST 到匯入端點：
   ```bash
   curl -X POST http://localhost:5173/api/import \
     -H "content-type: application/json" \
     -d @changeset.json
   ```
4. 變更會套用到 `dev-data/<app>.json`。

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
   - 持久化一律走 `host.storage`（`list/get/save/remove`）——dev 寫本地檔、prod 寫 localStorage，由殼子決定。
2. 在 `apps.manifest.ts` 的陣列加一筆（`id` / `name` / `description` / `icon`(inline SVG) / `entry`）。
3. `pnpm build && pnpm upload` 發布。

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
