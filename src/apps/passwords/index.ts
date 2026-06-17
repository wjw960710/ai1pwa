/**
 * 帳密管理器 — 加密保險庫子應用。
 *
 * 一個檔案內含 HTML（DOM 建構）、CSS（注入 style）、script（邏輯）。
 * 透過殼子注入的 host.storage 做持久化，本身不關心存到 localStorage 還是本地檔。
 *
 * 安全模型（移植自 dev_ai_composer 的 dac credential）：
 *  - 帳密以 AES-256-GCM + PBKDF2-SHA256（600k 迭代）的密文信封落地，
 *    整個保險庫（Credential[]）加密成一個 Envelope，存成單筆記錄 { id:'vault', envelope }。
 *    → localStorage 與烤入 JS 的 seed 都只有密文，明文永不落地。
 *  - 開啟前需輸入 KEY 密碼解鎖；KEY 對一次後存進 sessionStorage，進出別的子應用都不必再輸入，
 *    直到關閉/重開分頁（網頁）才需重填。
 *  - build 會把 dev-data 的密文保險庫「烤進」本 bundle（取代 SEED_B64 哨兵），
 *    故上傳到 Drive 的 passwords.js 自帶加密快照：任何裝置載入、輸入 KEY 即可查看/編輯。
 *
 * build 會把本檔打包成單一 IIFE，掛上 window.__ai1app。
 */
import type { Host, DataRecord, AppModule } from '../../types.ts';

/* ------------------------------- 型別 ------------------------------- */

interface CredField {
  name: string;
  value: string;
}

interface Credential {
  id: string;
  name: string;
  description: string;
  fields: CredField[];
}

/** 加密信封（與 dev_ai_composer/scripts/lib/security-crypto.ts 同格式，Node ↔ WebCrypto 互通）。 */
interface Envelope {
  v: 1;
  alg: 'AES-256-GCM';
  kdf: 'PBKDF2-SHA256';
  iter: number;
  salt: string; // base64(16B)
  iv: string; // base64(12B)
  ct: string; // base64(ciphertext ‖ 16B authTag)
}

/** 落地的單筆保險庫記錄。 */
interface VaultRecord extends DataRecord {
  id: 'vault';
  envelope: Envelope;
}

/* ------------------------------- 常數 ------------------------------- */

const ITER = 600_000; // PBKDF2 迭代次數（密文會被攜出，靠高迭代抗離線暴破）
const SALT_LEN = 16;
const IV_LEN = 12; // GCM 標準 nonce 長度
const VAULT_ID = 'vault';

const STYLE_ID = 'pw-app-style';
/** KEY 密碼在分頁存活期間的存放點。同 origin 任何子應用都讀得到（共用解鎖的固有取捨）；關閉分頁即清。 */
const SS_KEY = 'ai1:cred:key';
/** 密碼產生器設定（記住下次沿用）。 */
const GEN_OPTS_KEY = 'ai1:cred:genopts';

// build 注入點：dev-data 的密文保險庫會以 base64 取代此哨兵（見 scripts/build.ts）。
// 未替換時以 '_' 開頭（標準 base64 字母 A-Za-z0-9+/= 不含 '_'），代表「無烤入快照」。
const SEED_B64 = '__AI1_SEED__';

// 特殊符號集（含反引號 / 引號 / 反斜線）：以字元碼組字串，避免字面值干擾。
const SPECIAL = String.fromCharCode(
  43, 45, 44, 46, 58, 59, 61, 126, 63, 96, 39, 34, 124, 92, 47, 60, 62, 40, 41, 91, 93, 123, 125,
);

const CSS = `
.pw { display: flex; flex-direction: column; gap: 16px; }
.pw-toolbar { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.pw-toolbar .pw-count { color: var(--muted, #94a3b8); font-size: .85rem; }
.pw-toolbar-btns { display: flex; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
.pw-btn {
  border: 1px solid var(--surface-2, #334155);
  background: var(--surface-2, #334155);
  color: var(--text, #e2e8f0);
  border-radius: 10px; padding: 8px 14px; font-size: .9rem; cursor: pointer;
}
.pw-btn.primary { background: var(--primary, #38bdf8); color: #06283d; border-color: transparent; font-weight: 600; }
.pw-btn.ghost { background: transparent; }
.pw-btn.danger { color: var(--danger, #f87171); border-color: var(--danger, #f87171); background: transparent; }
.pw-list { display: flex; flex-direction: column; gap: 10px; }
.pw-item {
  border: 1px solid var(--surface-2, #334155); background: var(--surface, #1e293b);
  border-radius: 12px; padding: 14px 16px; display: flex; flex-direction: column; gap: 6px;
}
.pw-item-top { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
.pw-item-name { font-weight: 600; }
.pw-item-desc { color: var(--muted, #94a3b8); font-size: .82rem; white-space: pre-wrap; word-break: break-word; }
.pw-row { display: flex; align-items: center; gap: 8px; font-size: .9rem; font-family: ui-monospace, monospace; }
.pw-row .pw-label { color: var(--muted, #94a3b8); min-width: 64px; flex-shrink: 0; font-family: system-ui, sans-serif; }
.pw-row .pw-val { flex: 1; word-break: break-all; }
.pw-mini { font-size: .75rem; padding: 3px 8px; }
.pw-actions { display: flex; gap: 8px; margin-top: 4px; }
.pw-empty { color: var(--muted, #94a3b8); text-align: center; padding: 30px 0; }
.pw-field { display: flex; flex-direction: column; gap: 4px; }
.pw-field label { font-size: .8rem; color: var(--muted, #94a3b8); }
.pw-field input, .pw-field textarea {
  width: 100%; padding: 9px 11px; border-radius: 9px;
  border: 1px solid var(--surface-2, #334155); background: var(--bg, #0f172a);
  color: var(--text, #e2e8f0); font-size: .92rem; font-family: inherit;
}
.pw-form {
  display: flex; flex-direction: column; gap: 10px;
  border: 1px solid var(--surface-2, #334155); background: var(--surface, #1e293b);
  border-radius: 12px; padding: 16px;
}
.pw-form-actions { display: flex; gap: 8px; justify-content: flex-end; }

/* KEY 密碼閘 */
.pw-gate {
  border: 1px solid var(--surface-2, #334155); background: var(--surface, #1e293b);
  border-radius: 12px; padding: 22px 18px; display: flex; flex-direction: column; gap: 12px;
  max-width: 420px; margin: 24px auto 0;
}
.pw-gate h2 { margin: 0; font-size: 1.05rem; }
.pw-gate .pw-gate-hint { color: var(--muted, #94a3b8); font-size: .85rem; margin: 0; line-height: 1.5; }
.pw-gate input {
  width: 100%; padding: 11px 13px; border-radius: 10px;
  border: 1px solid var(--surface-2, #334155); background: var(--bg, #0f172a);
  color: var(--text, #e2e8f0); font-size: .95rem;
}
.pw-gate .pw-err { color: var(--danger, #f87171); font-size: .85rem; min-height: 1.2em; margin: 0; }

/* 動態欄位編輯 */
.pw-fields { display: flex; flex-direction: column; gap: 10px; }
.pw-fieldrow {
  border: 1px solid var(--surface-2, #334155); border-radius: 10px;
  padding: 9px; background: var(--bg, #0f172a); display: flex; flex-direction: column; gap: 6px;
}
.pw-fieldrow .pw-fname { width: 100%; }
.pw-fieldrow .pw-vrow { display: flex; gap: 6px; align-items: center; }
.pw-fieldrow .pw-vrow input { flex: 1; min-width: 0; }
.pw-icon-btn {
  flex-shrink: 0; padding: 8px 10px; border-radius: 9px; line-height: 1;
  border: 1px solid var(--surface-2, #334155); background: var(--surface-2, #334155);
  color: var(--text, #e2e8f0); cursor: pointer; font-size: .9rem;
}

/* 密碼產生器面板 */
.pw-gen {
  border: 1px solid var(--surface-2, #334155); border-radius: 10px;
  padding: 11px; background: var(--surface, #1e293b); display: flex; flex-direction: column; gap: 10px;
}
.pw-gen-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.pw-gen-label { color: var(--muted, #94a3b8); font-size: .8rem; }
.pw-gen-len { display: flex; align-items: center; gap: 6px; }
.pw-step {
  width: 32px; height: 32px; padding: 0; font-size: 1rem; line-height: 1;
  border-radius: 8px; border: 1px solid var(--surface-2, #334155);
  background: var(--surface-2, #334155); color: var(--text, #e2e8f0); cursor: pointer;
}
.pw-len-input {
  width: 58px; padding: 7px 8px; border-radius: 8px; text-align: center;
  border: 1px solid var(--surface-2, #334155); background: var(--bg, #0f172a); color: var(--text, #e2e8f0);
}
.pw-checks { display: flex; flex-direction: column; gap: 7px; }
.pw-check { display: flex; align-items: center; gap: 8px; font-size: .85rem; color: var(--text, #e2e8f0); }
.pw-check input { width: auto; }
.pw-gen-err { color: var(--danger, #f87171); font-size: .8rem; min-height: 1em; }
`;

/* ------------------------------- helpers ------------------------------- */

function injectStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  document.head.append(style);
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  Object.assign(node, props);
  for (const c of children) node.append(c);
  return node;
}

function uid(): string {
  return (crypto as Crypto).randomUUID();
}

/* ------------------------------- 加解密（WebCrypto） ------------------------------- */

function b64encode(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function b64decode(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveKey(password: string, salt: BufferSource, iterations: number, usage: KeyUsage): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage],
  );
}

async function encryptEnvelope(obj: unknown, password: string): Promise<Envelope> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_LEN));
  const iv = crypto.getRandomValues(new Uint8Array(IV_LEN));
  const key = await deriveKey(password, salt, ITER, 'encrypt');
  // WebCrypto 的 AES-GCM 密文已含尾端 16B tag，與 Node 端 ct = ciphertext‖tag 契約一致。
  const ctBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj)));
  return {
    v: 1,
    alg: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    iter: ITER,
    salt: b64encode(salt),
    iv: b64encode(iv),
    ct: b64encode(new Uint8Array(ctBuf)),
  };
}

/** 解密；密碼錯 / 竄改 → throw（GCM tag 不符）。迭代數取自信封自帶的 env.iter。 */
async function decryptEnvelope(env: Envelope, password: string): Promise<unknown> {
  const key = await deriveKey(password, b64decode(env.salt), env.iter, 'decrypt');
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64decode(env.iv) }, key, b64decode(env.ct));
  return JSON.parse(new TextDecoder().decode(pt));
}

function isEnvelope(x: unknown): x is Envelope {
  if (!x || typeof x !== 'object') return false;
  const e = x as Record<string, unknown>;
  return (
    e.v === 1 &&
    e.alg === 'AES-256-GCM' &&
    typeof e.iter === 'number' &&
    typeof e.salt === 'string' &&
    typeof e.iv === 'string' &&
    typeof e.ct === 'string'
  );
}

/* ------------------------------- 保險庫存取 ------------------------------- */

function getBakedSeed(): DataRecord[] | null {
  if (SEED_B64.charAt(0) === '_') return null; // 未被 build 替換
  try {
    const json = new TextDecoder().decode(b64decode(SEED_B64));
    const arr = JSON.parse(json);
    return Array.isArray(arr) ? (arr as DataRecord[]) : null;
  } catch {
    return null;
  }
}

function findVault(records: DataRecord[]): VaultRecord | null {
  const rec = records.find((r) => r.id === VAULT_ID && isEnvelope((r as Record<string, unknown>).envelope));
  return (rec as VaultRecord | undefined) ?? null;
}

/** 舊版明文記錄（現有 dev-data 格式）：無 envelope、帶 account/password 或無 fields 陣列。 */
function isLegacy(r: DataRecord): boolean {
  const x = r as Record<string, unknown>;
  if (isEnvelope(x.envelope)) return false;
  if (typeof x.account === 'string' || typeof x.password === 'string') return true;
  return typeof x.name === 'string' && !Array.isArray(x.fields);
}

function legacyToCredential(r: DataRecord): Credential {
  const x = r as Record<string, unknown>;
  const fields: CredField[] = [];
  if (x.account != null) fields.push({ name: '帳號', value: String(x.account) });
  if (x.password != null) fields.push({ name: '密碼', value: String(x.password) });
  return {
    id: typeof x.id === 'string' ? x.id : uid(),
    name: typeof x.name === 'string' ? x.name : '',
    description: typeof x.description === 'string' ? x.description : '',
    fields,
  };
}

function isSecretField(name: string): boolean {
  return /密碼|password|pass|pin|金鑰|key|secret|token/i.test(name);
}

function sessGetKey(): string | null {
  try {
    return sessionStorage.getItem(SS_KEY);
  } catch {
    return null;
  }
}

function sessSetKey(k: string): void {
  try {
    sessionStorage.setItem(SS_KEY, k);
  } catch {
    /* 隱私模式 / 容量滿不致崩潰 */
  }
}

/* ------------------------------- 密碼產生器 ------------------------------- */

interface GenOpts {
  length: number;
  digits: boolean;
  upper: boolean;
  lower: boolean;
  common: boolean;
  special: boolean;
}

function loadGenOpts(): GenOpts {
  let o: Record<string, unknown> = {};
  try {
    const raw = localStorage.getItem(GEN_OPTS_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (p && typeof p === 'object') o = p as Record<string, unknown>;
    }
  } catch {
    /* ignore */
  }
  return {
    length: typeof o.length === 'number' && o.length > 0 ? Math.min(128, o.length) : 16,
    digits: o.digits !== false,
    upper: o.upper !== false,
    lower: o.lower !== false,
    common: o.common !== false,
    special: o.special === true,
  };
}

function persistGenOpts(o: GenOpts): void {
  try {
    localStorage.setItem(GEN_OPTS_KEY, JSON.stringify(o));
  } catch {
    /* ignore */
  }
}

/** 以 crypto.getRandomValues 產生密碼；保證每個勾選字集至少出現一次，再 Fisher-Yates 洗牌。 */
function genPassword(o: GenOpts): string {
  const sets: string[] = [];
  if (o.digits) sets.push('0123456789');
  if (o.upper) sets.push('ABCDEFGHIJKLMNOPQRSTUVWXYZ');
  if (o.lower) sets.push('abcdefghijklmnopqrstuvwxyz');
  if (o.common) sets.push('!@#$%^&*');
  if (o.special) sets.push(SPECIAL);
  if (sets.length === 0) return '';
  const all = sets.join('');
  const len = Math.min(128, Math.max(1, o.length | 0));
  const rnd = new Uint32Array(len);
  crypto.getRandomValues(rnd);
  const chars: string[] = [];
  let i = 0;
  for (; i < sets.length && i < len; i++) chars.push(sets[i].charAt(rnd[i] % sets[i].length));
  for (; i < len; i++) chars.push(all.charAt(rnd[i] % all.length));
  const sh = new Uint32Array(len);
  crypto.getRandomValues(sh);
  for (let k = len - 1; k > 0; k--) {
    const j = sh[k] % (k + 1);
    const t = chars[k];
    chars[k] = chars[j];
    chars[j] = t;
  }
  return chars.join('');
}

/* ------------------------------- 應用 ------------------------------- */

const app: AppModule = {
  async mount(root: HTMLElement, host: Host): Promise<void> {
    injectStyle();

    const container = el('div', { className: 'pw' });
    root.replaceChildren(container);

    // 解鎖 / 資料狀態
    let key: string | null = null;
    let creds: Credential[] = [];
    let unlocked = false;
    let gateMode: 'unlock' | 'migrate' | 'create' = 'create';
    let vaultEnvelope: Envelope | null = null; // 待解的密文（unlock 模式）
    let legacyCreds: Credential[] = []; // 待加密的舊明文（migrate 模式）
    let bakedUsed = false; // 來源為烤入快照（需在首次解鎖後寫回本機）

    // 表單狀態
    let editing: Credential | null = null;
    let showForm = false;
    let genRow: number | null = null; // 密碼產生器面板開在哪一欄
    const genOpts = loadGenOpts();
    let genErr = '';

    /* ---------- 載入 / 解鎖 ---------- */

    async function persistVault(): Promise<void> {
      if (key == null) return;
      const env = await encryptEnvelope(creds, key);
      const rec: VaultRecord = { id: VAULT_ID, envelope: env };
      await host.storage.save(rec);
    }

    // 產生「seed 寫入指令」：把目前帳密加密成整包密文 → base64 → 組成可在本機執行的指令。
    // 在本機跑該指令會寫入 seed/<app>.json，再 pnpm menu build 即把這份加密快照烤進 app JS。
    // 帶的是密文，KEY 不離開瀏覽器。
    async function copySeedCommand(): Promise<void> {
      if (key == null) return;
      const env = await encryptEnvelope(creds, key);
      const records: VaultRecord[] = [{ id: VAULT_ID, envelope: env }];
      const b64 = b64encode(new TextEncoder().encode(JSON.stringify(records)));
      const cmd = `pnpm menu seed:set ${host.appId} ${b64}`;
      try {
        await navigator.clipboard.writeText(cmd);
        alert('已複製 seed 寫入指令到剪貼簿。\n在本機專案目錄執行後，再跑 pnpm menu build 即可把目前帳密烤進 app。');
      } catch {
        prompt('複製以下指令，在本機專案目錄執行：', cmd);
      }
    }

    async function boot(): Promise<void> {
      let records = await host.storage.list();
      if (records.length === 0) {
        const baked = getBakedSeed();
        if (baked && baked.length) {
          records = baked;
          bakedUsed = true;
        }
      }

      const vault = findVault(records);
      if (vault) {
        vaultEnvelope = vault.envelope;
        gateMode = 'unlock';
      } else {
        const legacy = records.filter(isLegacy);
        if (legacy.length) {
          legacyCreds = legacy.map(legacyToCredential);
          gateMode = 'migrate';
        } else {
          gateMode = 'create';
        }
      }

      // 嘗試以 sessionStorage 內的 KEY 自動解鎖（僅 unlock 模式）。
      if (gateMode === 'unlock' && vaultEnvelope) {
        const saved = sessGetKey();
        if (saved != null) {
          try {
            const data = await decryptEnvelope(vaultEnvelope, saved);
            creds = Array.isArray(data) ? (data as Credential[]) : [];
            key = saved;
            unlocked = true;
            if (bakedUsed) await persistVault(); // 把烤入快照寫回本機，後續編輯走 localStorage
          } catch {
            /* KEY 過期 / 不符 → 落回閘門 */
          }
        }
      }

      render();
    }

    async function submitKey(password: string, errEl: HTMLElement): Promise<void> {
      if (!password) {
        errEl.textContent = '請輸入 KEY 密碼';
        return;
      }
      try {
        if (gateMode === 'unlock' && vaultEnvelope) {
          errEl.textContent = '解密中…';
          const data = await decryptEnvelope(vaultEnvelope, password);
          creds = Array.isArray(data) ? (data as Credential[]) : [];
          key = password;
          if (bakedUsed) await persistVault();
        } else if (gateMode === 'migrate') {
          creds = legacyCreds;
          key = password;
          await persistVault();
          // 清掉舊明文記錄（只保留密文 vault）。
          const records = await host.storage.list();
          for (const r of records) {
            if (r.id !== VAULT_ID) await host.storage.remove(r.id);
          }
        } else {
          creds = [];
          key = password;
          await persistVault();
        }
        sessSetKey(password);
        unlocked = true;
        render();
      } catch {
        errEl.textContent = '密碼錯誤或資料已損毀，請重試';
      }
    }

    /* ---------- 畫面：KEY 閘 ---------- */

    function renderGate(): void {
      const title =
        gateMode === 'unlock'
          ? '🔒 輸入 KEY 解鎖'
          : gateMode === 'migrate'
            ? '🔐 設定 KEY 以加密既有資料'
            : '🔐 設定 KEY（建立保險庫）';
      const hint =
        gateMode === 'unlock'
          ? '輸入加密時所用的 KEY 密碼以檢視帳密。'
          : gateMode === 'migrate'
            ? `偵測到 ${legacyCreds.length} 筆未加密資料，設定 KEY 後將就地加密。`
            : '為保險庫設定一組 KEY 密碼，之後以此 KEY 加解密所有帳密。請牢記，遺失無法復原。';

      const input = el('input', { type: 'password', placeholder: 'KEY 密碼', autocomplete: 'off' });
      const err = el('p', { className: 'pw-err' });
      const btn = el('button', {
        className: 'pw-btn primary',
        type: 'submit',
        textContent: gateMode === 'unlock' ? '解鎖' : '設定並進入',
      });

      const form = el('form', { className: 'pw-gate' }, [
        el('h2', { textContent: title }),
        el('p', { className: 'pw-gate-hint', textContent: hint }),
        input,
        btn,
        err,
      ]);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        void submitKey(input.value, err);
      });

      container.replaceChildren(form);
      input.focus();
    }

    /* ---------- 畫面：主畫面 ---------- */

    function render(): void {
      if (!unlocked) {
        renderGate();
        return;
      }

      const addBtn = el('button', { className: 'pw-btn primary', textContent: '＋ 新增' });
      addBtn.addEventListener('click', () => {
        editing = {
          id: uid(),
          name: '',
          description: '',
          fields: [
            { name: '帳號', value: '' },
            { name: '密碼', value: '' },
          ],
        };
        showForm = true;
        genRow = null;
        genErr = '';
        render();
      });

      const seedBtn = el('button', { className: 'pw-btn ghost', textContent: '複製 seed 指令' });
      seedBtn.addEventListener('click', () => void copySeedCommand());

      const toolbar = el('div', { className: 'pw-toolbar' }, [
        el('span', { className: 'pw-count', textContent: `${creds.length} 筆` }),
        el('div', { className: 'pw-toolbar-btns' }, [seedBtn, addBtn]),
      ]);

      const children: Node[] = [toolbar];
      if (showForm && editing) children.push(renderForm(editing));

      if (!creds.length && !showForm) {
        children.push(el('div', { className: 'pw-empty', textContent: '尚無資料，點「新增」建立第一筆。' }));
      } else if (creds.length) {
        const list = el('div', { className: 'pw-list' });
        for (const rec of creds) list.append(renderItem(rec));
        children.push(list);
      }

      container.replaceChildren(...children);
    }

    /* ---------- 動態欄位編輯表單 ---------- */

    function renderForm(draft: Credential): HTMLElement {
      const nameI = el('input', { type: 'text', value: draft.name, placeholder: '例如 GitHub' });
      nameI.addEventListener('input', () => (draft.name = nameI.value));
      const descI = el('input', { type: 'text', value: draft.description, placeholder: '用途說明（選填）' });
      descI.addEventListener('input', () => (draft.description = descI.value));

      const field = (labelText: string, input: HTMLElement) =>
        el('div', { className: 'pw-field' }, [el('label', { textContent: labelText }), input]);

      const fieldsWrap = el('div', { className: 'pw-fields' });
      draft.fields.forEach((f, i) => {
        fieldsWrap.append(renderFieldRow(draft, f, i));
        if (genRow === i) fieldsWrap.append(renderGenPanel(draft, i));
      });

      const addField = el('button', { className: 'pw-btn ghost', textContent: '＋ 新增欄位' });
      addField.addEventListener('click', () => {
        draft.fields.push({ name: '', value: '' });
        render();
      });

      const save = el('button', { className: 'pw-btn primary', textContent: '儲存' });
      save.addEventListener('click', async () => {
        const name = draft.name.trim();
        if (!name) {
          alert('請輸入名稱');
          return;
        }
        const clean: Credential = {
          id: draft.id,
          name,
          description: draft.description.trim(),
          fields: draft.fields
            .map((f) => ({ name: f.name.trim(), value: f.value }))
            .filter((f) => f.name !== '' || f.value !== ''),
        };
        const idx = creds.findIndex((c) => c.id === clean.id);
        if (idx >= 0) creds[idx] = clean;
        else creds.push(clean);
        await persistVault();
        editing = null;
        showForm = false;
        genRow = null;
        render();
      });

      const cancel = el('button', { className: 'pw-btn ghost', textContent: '取消' });
      cancel.addEventListener('click', () => {
        editing = null;
        showForm = false;
        genRow = null;
        render();
      });

      return el('div', { className: 'pw-form' }, [
        field('名稱', nameI),
        field('描述', descI),
        field('欄位（帳號 / 密碼 / 金鑰…）', fieldsWrap),
        addField,
        el('div', { className: 'pw-form-actions' }, [cancel, save]),
      ]);
    }

    function renderFieldRow(draft: Credential, f: CredField, i: number): HTMLElement {
      const nm = el('input', { type: 'text', className: 'pw-fname', value: f.name, placeholder: '欄位名' });
      nm.addEventListener('input', () => (f.name = nm.value));

      const vl = el('input', { type: 'text', value: f.value, placeholder: '欄位值' });
      vl.addEventListener('input', () => (f.value = vl.value));

      const gen = el('button', { className: 'pw-icon-btn', type: 'button', textContent: '🎲', title: '產生密碼' });
      gen.addEventListener('click', () => {
        genRow = genRow === i ? null : i;
        genErr = '';
        render();
      });

      const del = el('button', { className: 'pw-icon-btn', type: 'button', textContent: '✕', title: '刪除欄位' });
      del.addEventListener('click', () => {
        draft.fields.splice(i, 1);
        if (genRow === i) genRow = null;
        render();
      });

      return el('div', { className: 'pw-fieldrow' }, [nm, el('div', { className: 'pw-vrow' }, [vl, gen, del])]);
    }

    function renderGenPanel(draft: Credential, i: number): HTMLElement {
      const lenInput = el('input', {
        type: 'number',
        className: 'pw-len-input',
        value: String(genOpts.length),
        min: '1',
        max: '128',
      });
      const setLen = (v: number): void => {
        genOpts.length = Math.min(128, Math.max(1, v | 0));
        persistGenOpts(genOpts);
        render();
      };
      lenInput.addEventListener('input', () => {
        const n = parseInt(lenInput.value, 10);
        if (!Number.isNaN(n)) {
          genOpts.length = Math.min(128, Math.max(1, n));
          persistGenOpts(genOpts);
        }
      });
      const minus = el('button', { className: 'pw-step', type: 'button', textContent: '−' });
      minus.addEventListener('click', () => setLen(genOpts.length - 1));
      const plus = el('button', { className: 'pw-step', type: 'button', textContent: '＋' });
      plus.addEventListener('click', () => setLen(genOpts.length + 1));

      const lenRow = el('div', { className: 'pw-gen-row' }, [
        el('span', { className: 'pw-gen-label', textContent: '密碼長度' }),
        el('div', { className: 'pw-gen-len' }, [minus, lenInput, plus]),
      ]);

      const checks = el('div', { className: 'pw-checks' });
      const addCheck = (k: 'digits' | 'upper' | 'lower' | 'common' | 'special', label: string): void => {
        const cb = el('input', { type: 'checkbox', checked: genOpts[k] });
        cb.addEventListener('change', () => {
          genOpts[k] = cb.checked;
          persistGenOpts(genOpts);
          genErr = '';
        });
        checks.append(el('label', { className: 'pw-check' }, [cb, document.createTextNode(label)]));
      };
      addCheck('digits', '數字 (0~9)');
      addCheck('upper', '大寫英文字母 (A~Z)');
      addCheck('lower', '小寫英文字母 (a~z)');
      addCheck('common', '常用符號 (!@#$%^&*)');
      addCheck('special', `特殊符號 (${SPECIAL})`);

      const err = el('div', { className: 'pw-gen-err', textContent: genErr });
      const gen = el('button', { className: 'pw-btn primary', type: 'button', textContent: '🎲 生成並填入' });
      gen.addEventListener('click', () => {
        const pw = genPassword(genOpts);
        if (!pw) {
          genErr = '請至少勾選一種字元類型';
          render();
          return;
        }
        draft.fields[i].value = pw;
        genErr = '';
        render();
      });

      return el('div', { className: 'pw-gen' }, [lenRow, checks, gen, err]);
    }

    /* ---------- 列表項 ---------- */

    function renderItem(rec: Credential): HTMLElement {
      const rows: Node[] = [
        el('div', { className: 'pw-item-top' }, [el('span', { className: 'pw-item-name', textContent: rec.name })]),
      ];
      if (rec.description) rows.push(el('div', { className: 'pw-item-desc', textContent: rec.description }));

      for (const f of rec.fields) rows.push(renderFieldView(f));

      const edit = el('button', { className: 'pw-btn ghost pw-mini', textContent: '編輯' });
      edit.addEventListener('click', () => {
        // 深拷貝以免編輯途中污染原資料。
        editing = {
          id: rec.id,
          name: rec.name,
          description: rec.description,
          fields: rec.fields.map((f) => ({ ...f })),
        };
        if (editing.fields.length === 0) editing.fields.push({ name: '', value: '' });
        showForm = true;
        genRow = null;
        genErr = '';
        render();
      });

      const del = el('button', { className: 'pw-btn danger pw-mini', textContent: '刪除' });
      del.addEventListener('click', async () => {
        if (!confirm(`刪除「${rec.name}」？`)) return;
        creds = creds.filter((c) => c.id !== rec.id);
        await persistVault();
        render();
      });

      rows.push(el('div', { className: 'pw-actions' }, [edit, del]));
      return el('div', { className: 'pw-item' }, rows);
    }

    function renderFieldView(f: CredField): HTMLElement {
      const secret = isSecretField(f.name);
      let revealed = !secret;
      const val = el('span', { className: 'pw-val' });
      const sync = (): void => {
        val.textContent = revealed ? f.value || '（空）' : '••••••••';
      };
      sync();

      const parts: Node[] = [el('span', { className: 'pw-label', textContent: f.name || '（未命名）' }), val];

      if (secret) {
        const toggle = el('button', { className: 'pw-btn ghost pw-mini', textContent: '顯示' });
        toggle.addEventListener('click', () => {
          revealed = !revealed;
          sync();
          toggle.textContent = revealed ? '隱藏' : '顯示';
        });
        parts.push(toggle);
      }

      const copy = el('button', { className: 'pw-btn ghost pw-mini', textContent: '複製' });
      copy.addEventListener('click', () => {
        navigator.clipboard?.writeText(f.value).catch(() => {
          /* 忽略 */
        });
        copy.textContent = '已複製';
        setTimeout(() => (copy.textContent = '複製'), 1200);
      });
      parts.push(copy);

      return el('div', { className: 'pw-row' }, parts);
    }

    await boot();
  },

  unmount(): void {
    // 不清 sessionStorage（KEY 需跨子應用保留，直到分頁關閉）。
    document.getElementById(STYLE_ID)?.remove();
  },
};

// 掛載到全域，供殼子讀取。
(globalThis as typeof globalThis & { __ai1app?: AppModule }).__ai1app = app;
