/**
 * 範例：複製本檔為 `env.local.ts`（根目錄）並填入真實值。
 * `env.local.ts`（以及任何 *.local.ts / *.local.json）都不會進入版本控制。
 */
import type { Env } from './env.ts';

export const envLocal: Partial<Env> = {
  // 殼子讀取用的 Drive API key（限制到 Drive API）。
  driveApiKey: 'AIza...your-api-key...',

  // 放置 manifest.json 與各 app JS 的 Drive 資料夾 ID（資料夾 URL 末段）。
  // 須設為「知道連結者可檢視」讓殼子用 API key 讀取。
  driveFolderId: '1AbCdEf...your-folder-id...',

  // OAuth 2.0 用戶端（Desktop app 類型）—— 個人帳號用它上傳，檔案歸你本人所有。
  oauthClientId: '1234567890-abc...apps.googleusercontent.com',
  oauthClientSecret: 'GOCSPX-...your-secret...',

  // 一次性登入後存放 token 的路徑（gitignore 已忽略 *.local.json）。
  oauthTokenPath: './oauth-token.local.json',

  // 部署殼子的分支與 remote（可留預設）。
  ghPagesBranch: 'gh-pages',
  gitRemote: 'origin',
};
