/**
 * 判斷目前執行環境：本地開發伺服器 vs 生產（GH Pages / Drive）。
 *
 * dev server 會在送出的 HTML 注入 `window.__DEV__ = true`，
 * 生產部署的 index.html 不含該旗標，因此可據此切換行為。
 */
export const isDev: boolean = typeof window !== 'undefined' && window.__DEV__ === true;
