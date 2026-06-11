/**
 * 帳密管理器 — 範例子應用。
 *
 * 一個檔案內含 HTML（DOM 建構）、CSS（注入 style）、script（邏輯）。
 * 透過殼子注入的 host.storage 做持久化，本身不關心存到 localStorage 還是本地檔。
 *
 * build 會把本檔打包成單一 IIFE，掛上 window.__ai1app。
 */
import type { Host, DataRecord, AppModule } from '../../types.ts';

interface Credential extends DataRecord {
  id: string;
  name: string;
  description: string;
  account: string;
  password: string;
}

const STYLE_ID = 'pw-app-style';

const CSS = `
.pw {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.pw-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.pw-toolbar .pw-count { color: var(--muted, #94a3b8); font-size: .85rem; }
.pw-btn {
  border: 1px solid var(--surface-2, #334155);
  background: var(--surface-2, #334155);
  color: var(--text, #e2e8f0);
  border-radius: 10px;
  padding: 8px 14px;
  font-size: .9rem;
  cursor: pointer;
}
.pw-btn.primary { background: var(--primary, #38bdf8); color: #06283d; border-color: transparent; font-weight: 600; }
.pw-btn.ghost { background: transparent; }
.pw-btn.danger { color: var(--danger, #f87171); border-color: var(--danger, #f87171); background: transparent; }
.pw-list { display: flex; flex-direction: column; gap: 10px; }
.pw-item {
  border: 1px solid var(--surface-2, #334155);
  background: var(--surface, #1e293b);
  border-radius: 12px;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.pw-item-top { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
.pw-item-name { font-weight: 600; }
.pw-item-desc { color: var(--muted, #94a3b8); font-size: .82rem; }
.pw-row { display: flex; align-items: center; gap: 8px; font-size: .9rem; font-family: ui-monospace, monospace; }
.pw-row .pw-label { color: var(--muted, #94a3b8); width: 42px; font-family: system-ui, sans-serif; }
.pw-row .pw-val { flex: 1; word-break: break-all; }
.pw-mini { font-size: .75rem; padding: 3px 8px; }
.pw-actions { display: flex; gap: 8px; margin-top: 4px; }
.pw-empty { color: var(--muted, #94a3b8); text-align: center; padding: 30px 0; }
.pw-field { display: flex; flex-direction: column; gap: 4px; }
.pw-field label { font-size: .8rem; color: var(--muted, #94a3b8); }
.pw-field input, .pw-field textarea {
  width: 100%;
  padding: 9px 11px;
  border-radius: 9px;
  border: 1px solid var(--surface-2, #334155);
  background: var(--bg, #0f172a);
  color: var(--text, #e2e8f0);
  font-size: .92rem;
  font-family: inherit;
}
.pw-form { display: flex; flex-direction: column; gap: 10px;
  border: 1px solid var(--surface-2, #334155); background: var(--surface, #1e293b);
  border-radius: 12px; padding: 16px; }
.pw-form-actions { display: flex; gap: 8px; justify-content: flex-end; }
`;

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

const app: AppModule = {
  async mount(root: HTMLElement, host: Host): Promise<void> {
    injectStyle();

    const container = el('div', { className: 'pw' });
    root.replaceChildren(container);

    let editing: Credential | null = null;
    let showForm = false;

    async function render(): Promise<void> {
      const records = (await host.storage.list()) as Credential[];

      const addBtn = el('button', { className: 'pw-btn primary', textContent: '＋ 新增' });
      addBtn.addEventListener('click', () => {
        editing = null;
        showForm = true;
        void render();
      });

      const toolbar = el('div', { className: 'pw-toolbar' }, [
        el('span', { className: 'pw-count', textContent: `${records.length} 筆${host.isDev ? '（開發模式）' : ''}` }),
        addBtn,
      ]);

      const children: Node[] = [toolbar];

      if (showForm) {
        children.push(renderForm());
      }

      if (!records.length && !showForm) {
        children.push(el('div', { className: 'pw-empty', textContent: '尚無資料，點「新增」建立第一筆。' }));
      } else {
        const list = el('div', { className: 'pw-list' });
        for (const rec of records) list.append(renderItem(rec));
        children.push(list);
      }

      container.replaceChildren(...children);
    }

    function renderForm(): HTMLElement {
      const nameI = el('input', { type: 'text', value: editing?.name ?? '', placeholder: '例如 GitHub' });
      const descI = el('input', { type: 'text', value: editing?.description ?? '', placeholder: '用途說明' });
      const accI = el('input', { type: 'text', value: editing?.account ?? '', placeholder: '帳號 / Email' });
      const pwI = el('input', { type: 'text', value: editing?.password ?? '', placeholder: '密碼' });

      const save = el('button', { className: 'pw-btn primary', textContent: '儲存' });
      save.addEventListener('click', async () => {
        const name = nameI.value.trim();
        if (!name) {
          alert('請輸入名稱');
          return;
        }
        const rec: Credential = {
          id: editing?.id ?? uid(),
          name,
          description: descI.value.trim(),
          account: accI.value.trim(),
          password: pwI.value,
        };
        await host.storage.save(rec);
        editing = null;
        showForm = false;
        await render();
      });

      const cancel = el('button', { className: 'pw-btn ghost', textContent: '取消' });
      cancel.addEventListener('click', () => {
        editing = null;
        showForm = false;
        void render();
      });

      const field = (labelText: string, input: HTMLElement) =>
        el('div', { className: 'pw-field' }, [el('label', { textContent: labelText }), input]);

      return el('div', { className: 'pw-form' }, [
        field('名稱', nameI),
        field('描述', descI),
        field('帳號', accI),
        field('密碼', pwI),
        el('div', { className: 'pw-form-actions' }, [cancel, save]),
      ]);
    }

    function renderItem(rec: Credential): HTMLElement {
      let revealed = false;
      const pwVal = el('span', { className: 'pw-val' });

      const toggle = el('button', { className: 'pw-btn ghost pw-mini', textContent: '顯示' });
      const syncPw = () => {
        pwVal.textContent = revealed ? rec.password || '（空）' : '••••••••';
        toggle.textContent = revealed ? '隱藏' : '顯示';
      };
      toggle.addEventListener('click', () => {
        revealed = !revealed;
        syncPw();
      });
      syncPw();

      const copy = el('button', { className: 'pw-btn ghost pw-mini', textContent: '複製密碼' });
      copy.addEventListener('click', () => {
        navigator.clipboard?.writeText(rec.password).catch(() => {
          /* 忽略 */
        });
        copy.textContent = '已複製';
        setTimeout(() => (copy.textContent = '複製密碼'), 1200);
      });

      const edit = el('button', { className: 'pw-btn ghost pw-mini', textContent: '編輯' });
      edit.addEventListener('click', () => {
        editing = rec;
        showForm = true;
        void render();
      });

      const del = el('button', { className: 'pw-btn danger pw-mini', textContent: '刪除' });
      del.addEventListener('click', async () => {
        if (!confirm(`刪除「${rec.name}」？`)) return;
        await host.storage.remove(rec.id);
        await render();
      });

      return el('div', { className: 'pw-item' }, [
        el('div', { className: 'pw-item-top' }, [
          el('span', { className: 'pw-item-name', textContent: rec.name }),
        ]),
        rec.description
          ? el('div', { className: 'pw-item-desc', textContent: rec.description })
          : document.createComment(''),
        el('div', { className: 'pw-row' }, [
          el('span', { className: 'pw-label', textContent: '帳號' }),
          el('span', { className: 'pw-val', textContent: rec.account || '（空）' }),
        ]),
        el('div', { className: 'pw-row' }, [
          el('span', { className: 'pw-label', textContent: '密碼' }),
          pwVal,
          toggle,
        ]),
        el('div', { className: 'pw-actions' }, [copy, edit, del]),
      ]);
    }

    await render();
  },

  unmount(): void {
    document.getElementById(STYLE_ID)?.remove();
  },
};

// 掛載到全域，供殼子讀取。
(globalThis as typeof globalThis & { __ai1app?: AppModule }).__ai1app = app;
