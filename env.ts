/**
 * 本地（Node 端）環境配置。
 *
 * 這裡只放「預設值 / 型別」，真實的金鑰與 ID 請寫在 `env.local.ts`
 * （該檔由 .gitignore 排除，不進版控）。執行 build / upload / deploy 時，
 * env.local.ts 的內容會覆蓋這裡的預設值。
 *
 * 注意：本檔僅用於 Node 端腳本（build/publish/deploy/dev-server）。
 *       瀏覽器殼子的 Drive 金鑰與資料夾 ID 是由使用者在頁面上輸入並存於 localStorage，
 *       不會從這裡帶入打包產物。
 */

export interface Env {
  /** Google Drive API key（供殼子讀取公開資料夾；此處僅用於本地測試 / 產生範例）。 */
  driveApiKey: string;
  /** 放置 manifest.json 與各 app JS 的 Drive 資料夾 ID。 */
  driveFolderId: string;
  /**
   * OAuth 2.0 用戶端 ID（Desktop app 類型）。
   * 個人 Google 帳號用 OAuth 上傳：檔案歸你本人所有、用你的配額
   * （Service Account 在「我的雲端硬碟」沒有配額，無法上傳）。
   */
  oauthClientId: string;
  /** OAuth 2.0 用戶端密鑰。 */
  oauthClientSecret: string;
  /** 一次性登入後存放 token（含 refresh token）的路徑（gitignore）。 */
  oauthTokenPath: string;
  /** 部署殼子的 GitHub Pages 分支。 */
  ghPagesBranch: string;
  /** 部署時推送的 git remote 名稱。 */
  gitRemote: string;
}

const defaults: Env = {
  driveApiKey: '',
  driveFolderId: '',
  oauthClientId: '',
  oauthClientSecret: '',
  oauthTokenPath: './oauth-token.local.json',
  ghPagesBranch: 'gh-pages',
  gitRemote: 'origin',
};

async function loadLocal(): Promise<Partial<Env>> {
  try {
    // 用非字面量 specifier，讓 TS 不靜態解析這個選用本地檔
    // （檔案可能不存在、或為使用者自行填寫的內容；執行期由 tsx 解析）。
    const spec = './env.local' + '.ts';
    const mod = (await import(spec)) as { envLocal?: Partial<Env>; default?: Partial<Env> };
    return mod.envLocal ?? mod.default ?? {};
  } catch {
    return {};
  }
}

let cached: Env | null = null;

/** 取得合併後的環境配置（defaults <- env.local）。 */
export async function getEnv(): Promise<Env> {
  if (cached) return cached;
  const local = await loadLocal();
  cached = { ...defaults, ...local };
  return cached;
}

/** 驗證 upload / auth 所需欄位齊備，否則丟出友善錯誤。 */
export function assertOAuthEnv(env: Env): void {
  const missing: string[] = [];
  if (!env.driveFolderId) missing.push('driveFolderId');
  if (!env.oauthClientId) missing.push('oauthClientId');
  if (!env.oauthClientSecret) missing.push('oauthClientSecret');
  if (missing.length) {
    throw new Error(
      `缺少必要環境配置：${missing.join(', ')}。請在 env.local.ts 補上（參考 env.local.example.ts）。`,
    );
  }
}
