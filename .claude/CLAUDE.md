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
   持久化位置由殼子依「是否開發模式」決定 —— 應用必須對此無感。
4. **本地檔不進版控**：`*.local.ts`、`*.local.json`（含 `oauth-token.local.json`）、`dist/`、`dev-data/`。改 `.gitignore` 前先確認。

## dev vs prod 持久化（關鍵差異）

| | 偵測方式 | 資料來源 | 寫入位置 | change log |
| --- | --- | --- | --- | --- |
| **生產**（GH Pages / 離線） | `window.__DEV__` 不存在 | Drive（API key 讀公開資料夾） | `localStorage['app:<id>:data']` | 每次變更 append 到 `app:<id>:changes`，供「複製改動」 |
| **開發**（dev server） | dev server 注入 `window.__DEV__=true` | dev server 本地資源 | `dev-data/<id>.json`（HTTP `PUT /api/data/:app`） | 不記錄 |

- 偵測在 `src/shell/runtime/env-detect.ts`（`isDev`）。
- 切換實作在 `src/shell/runtime/host.ts`（`createHost`）。
- dev server 注入點：`scripts/dev-server.ts` 的 `serveStatic`（把 `<body>` 換成帶 `__DEV__` 腳本）。

## 資料流 / 關鍵檔案

- `apps.manifest.ts` — 應用清單 single source of truth（`id/name/description/icon/entry`）。**新增應用改這裡**。
- `src/types.ts` — 殼子 ↔ 應用 共用型別契約（`Host`、`AppModule`、`DataRecord`、`ChangeSet`…）。
  - 注意：資料記錄型別叫 **`DataRecord`**（不要命名為 `Record`，會遮蔽 TS 內建的 `Record<K,V>`）。
- `src/shell/main.ts` — 殼子啟動：SW 註冊、Drive 設定輸入/清緩存、載 manifest、應用網格、下載並 `mount` 應用。
  - 應用契約：app bundle 是 IIFE，掛 `window.__ai1app = { mount, unmount? }`；殼子用 blob `<script>` 執行後呼叫 `mount(root, host)`。
- `src/shell/runtime/drive.ts` — Drive 唯讀（`files.list` 找檔 → `files.get?alt=media` 下載）。
- `src/shell/sw.ts` — 導覽用 network-first 回退 `index.html`；其餘 stale-while-revalidate。改快取版本請更新 `CACHE` 常數。
- `scripts/build.ts` — rolldown 打包殼子 + 各 app + 產 manifest。內聯靠替換 `index.html` 的 `/* INLINE_CSS */`、`/* INLINE_JS */` 標記。
- `scripts/auth.ts` — 一次性 OAuth 登入（loopback：起本機 server 當 redirect、開瀏覽器、接授權碼換 token），存到 `env.oauthTokenPath`。指令 **`pnpm auth`**。
- `scripts/publish.ts` — OAuth（refresh token）上傳/更新 Drive 檔（依名稱判斷新建或更新）。指令是 **`pnpm upload`**；需先 `pnpm auth`。
- `scripts/deploy.ts` — 在暫存目錄建全新 git repo，force-push 殼子到 `gh-pages`。
- `scripts/dev-server.ts` — Node http：服務 dist + 注入 `__DEV__`、`/api/data/:app`（GET/PUT）、`/api/import`（套用 change-set）。

## 指令

```bash
pnpm dev         # 開發伺服器（先 build 再服務 + 監看重建）
pnpm build       # → dist/
pnpm auth        # 一次性 OAuth 登入（產生 oauth-token.local.json）
pnpm upload      # 發布到 Drive（OAuth；注意不是 publish）
pnpm deploy      # 部署殼子到 gh-pages
pnpm typecheck   # tsc --noEmit
```

## 慣例 / 注意事項

- TS 設定 `verbatimModuleSyntax` + `allowImportingTsExtensions`：**import 要帶 `.ts` 副檔名**，型別用 `import type`。
- 所有 `scripts/*.ts` 與 `dev-server` 以 `tsx` 執行（ESM）。
- 環境配置在**根目錄** `env.ts`（型別/預設）＋ `env.local.ts`（真實值，gitignore）。`env.ts` 用非字面量 specifier 動態載入 `env.local.ts`，所以 TS 不會型別檢查使用者的本地檔（缺檔/欄位不符都不影響 build）。
- 改動完成後跑 `pnpm typecheck` 與 `pnpm build` 驗證；要驗證 dev 行為可 `pnpm dev` 後打 `/api/*` 端點。
- 殼子用 API key 讀取，意味著 **app JS 與 manifest 是公開可讀**（適合放程式碼，勿放機密）；使用者資料只存在本機。
