/**
 * 應用清單 — single source of truth。
 * build 會依此打包每個 app 的單一 JS，並產生 dist/manifest.json。
 *
 * 新增應用：在 src/apps/<id>/index.ts 寫好應用，於下方陣列加一筆即可。
 * icon 一律使用 inline SVG（請畫一個切合應用主題的圖標）。
 */
import type { AppSource } from './src/types.ts';

export const apps: AppSource[] = [
  {
    id: 'passwords',
    name: '帳密管理器',
    description: '儲存名稱、描述、帳號、密碼',
    // 鑰匙圖標，切合帳密主題。
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="7.5" cy="15.5" r="4.5"/>
      <path d="M10.7 12.3 19 4"/>
      <path d="M16 7l2.5 2.5"/>
      <path d="M14 9l2.5 2.5"/>
    </svg>`,
    entry: 'src/apps/passwords/index.ts',
  },
];
