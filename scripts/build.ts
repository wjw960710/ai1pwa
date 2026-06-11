/**
 * 打包腳本（rolldown）。
 *
 * 產物（dist/）：
 *  - index.html  ：殼子，內聯 shell JS 與 CSS（部署到 GH Pages）。
 *  - sw.js       ：Service Worker（部署到 GH Pages）。
 *  - apps/<id>.js：每個應用的單一 IIFE bundle（上傳到 Drive）。
 *  - manifest.json：應用清單（上傳到 Drive）。
 */
import { rolldown } from 'rolldown';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { apps } from '../apps.manifest.ts';
import type { Manifest } from '../src/types.ts';

const ROOT = path.resolve(fileURLToPath(import.meta.url), '../..');
const DIST = path.join(ROOT, 'dist');

/** 用 rolldown 把單一進入點打包成 IIFE 字串。 */
async function bundleToIife(entry: string, name: string): Promise<string> {
  const bundle = await rolldown({
    input: entry,
    // 若應用透過 CDN 取得外部依賴，可在此標記為 external 並於 generate 設定 globals。
  });
  const { output } = await bundle.generate({
    format: 'iife',
    name,
    minify: true,
  });
  await bundle.close();
  const chunk = output.find((o) => o.type === 'chunk');
  if (!chunk || chunk.type !== 'chunk') throw new Error(`打包無輸出：${entry}`);
  return chunk.code;
}

async function buildApps(): Promise<Manifest> {
  await fs.mkdir(path.join(DIST, 'apps'), { recursive: true });
  const entries: Manifest['apps'] = [];

  for (const app of apps) {
    const entry = path.join(ROOT, app.entry);
    const code = await bundleToIife(entry, `__ai1app_${app.id}`);
    const js = `${app.id}.js`;
    await fs.writeFile(path.join(DIST, 'apps', js), code, 'utf8');
    entries.push({ id: app.id, name: app.name, description: app.description, icon: app.icon, js });
    console.log(`  ✓ app: ${app.id} → dist/apps/${js}`);
  }

  const manifest: Manifest = {
    version: 1,
    generatedAt: new Date().toISOString(),
    apps: entries,
  };
  await fs.writeFile(path.join(DIST, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  console.log('  ✓ manifest.json');
  return manifest;
}

/** 主入口圖示（app-launcher 風格，full-bleed 以相容 maskable）。 */
const APP_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="96" fill="#0f172a"/><g fill="#38bdf8"><rect x="116" y="116" width="120" height="120" rx="26"/><rect x="276" y="116" width="120" height="120" rx="26"/><rect x="116" y="276" width="120" height="120" rx="26"/><rect x="276" y="276" width="120" height="120" rx="26"/></g></svg>`;

/** 產生 web app manifest 的 data URI（含 icons，使 PWA 可安裝）。 */
function buildWebManifestUri(iconUri: string): string {
  const manifest = {
    name: 'ai1pwa',
    short_name: 'ai1pwa',
    start_url: '.',
    scope: '.',
    display: 'standalone',
    background_color: '#0f172a',
    theme_color: '#0f172a',
    icons: [
      { src: iconUri, sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
      { src: iconUri, sizes: 'any', type: 'image/svg+xml', purpose: 'maskable' },
    ],
  };
  return `data:application/manifest+json,${encodeURIComponent(JSON.stringify(manifest))}`;
}

async function buildShell(): Promise<void> {
  const shellDir = path.join(ROOT, 'src', 'shell');
  const js = await bundleToIife(path.join(shellDir, 'main.ts'), '__ai1shell');
  const css = await fs.readFile(path.join(shellDir, 'styles.css'), 'utf8');
  const template = await fs.readFile(path.join(shellDir, 'index.html'), 'utf8');

  const iconUri = `data:image/svg+xml,${encodeURIComponent(APP_ICON_SVG)}`;
  const manifestUri = buildWebManifestUri(iconUri);

  const html = template
    .replace('/* INLINE_CSS */', () => css)
    .replace('/* INLINE_JS */', () => js)
    .replaceAll('%WEB_MANIFEST%', manifestUri)
    .replaceAll('%APP_ICON%', iconUri);

  await fs.writeFile(path.join(DIST, 'index.html'), html, 'utf8');
  console.log('  ✓ index.html（內聯 shell JS + CSS）');

  const sw = await bundleToIife(path.join(shellDir, 'sw.ts'), '__ai1sw');
  await fs.writeFile(path.join(DIST, 'sw.js'), sw, 'utf8');
  console.log('  ✓ sw.js');
}

async function main(): Promise<void> {
  await fs.rm(DIST, { recursive: true, force: true });
  await fs.mkdir(DIST, { recursive: true });
  console.log('打包應用…');
  await buildApps();
  console.log('打包殼子…');
  await buildShell();
  console.log(`完成 → ${path.relative(ROOT, DIST)}/`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
