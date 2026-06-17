/**
 * 部署殼子到 GitHub Pages 靜態頁分支（預設 gh-pages）。
 *
 * 只發布 dist/index.html 與 dist/sw.js（外加 .nojekyll）。
 * 做法：在暫存目錄建立全新 git 倉庫，force-push 到目標分支（該分支只需殼子，不需歷史）。
 *
 * 前置：能存取目標 git remote（預設 origin）。本腳本會先建置殼子（內部呼叫 build）。
 */
import { execSync, execFileSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getEnv } from '../env.ts';

const ROOT = path.resolve(fileURLToPath(import.meta.url), '../..');
const DIST = path.join(ROOT, 'dist');
const TMP = path.join(ROOT, '.gh-pages-tmp');

function git(args: string[], cwd: string): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

async function main(): Promise<void> {
  const env = await getEnv();

  console.log('建置殼子…');
  // 直接呼叫 build 腳本（不經 pnpm script——專案 scripts 已統一到 menu）。
  execSync('pnpm exec tsx scripts/build.ts', { cwd: ROOT, stdio: 'inherit' });

  const remoteUrl = git(['remote', 'get-url', env.gitRemote], ROOT);
  console.log(`目標：${remoteUrl} → ${env.ghPagesBranch}`);

  // 準備暫存目錄，只放殼子資產。
  await fs.rm(TMP, { recursive: true, force: true });
  await fs.mkdir(TMP, { recursive: true });
  await fs.copyFile(path.join(DIST, 'index.html'), path.join(TMP, 'index.html'));
  await fs.copyFile(path.join(DIST, 'sw.js'), path.join(TMP, 'sw.js'));
  await fs.writeFile(path.join(TMP, '.nojekyll'), '', 'utf8'); // 讓 GH Pages 原樣提供檔案

  git(['init', '-q'], TMP);
  git(['checkout', '-q', '-B', env.ghPagesBranch], TMP);
  git(['add', '-A'], TMP);
  git(['-c', 'user.name=ai1pwa-deploy', '-c', 'user.email=deploy@ai1pwa', 'commit', '-q', '-m', 'deploy shell'], TMP);
  git(['push', '-q', '--force', remoteUrl, `HEAD:${env.ghPagesBranch}`], TMP);

  await fs.rm(TMP, { recursive: true, force: true });
  console.log(`完成。已部署殼子到 ${env.ghPagesBranch} 分支。`);
}

main().catch((err) => {
  console.error(err.message ?? err);
  process.exit(1);
});
