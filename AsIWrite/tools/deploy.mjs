// Builds the release branch (main) from committed files only: the launcher and a player README —
// no source, tests or build config (those live on the dev / source branches).
//
//   node tools/deploy.mjs                 commit on top of origin/main (prints the push command)
//   node tools/deploy.mjs --push          … and push it
//   node tools/deploy.mjs --from <rev>    take the files from <rev> instead of HEAD
//
// The commit is made from git objects (a temporary index), so file modes (+x on the .command / .sh
// launchers) and line endings are exactly what is committed, and the working tree is not touched.
// Run it only after the game bundle named in launcher/runtime.lock is on GitHub Releases — the script
// checks that the download works before it commits anything.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** [path on main, path in this folder] */
const FILES = [
  ['AsIWrite Launcher.bat'],
  ['AsIWrite Launcher.command'],
  ['launcher/launch.ps1'],
  ['launcher/launch.sh'],
  ['launcher/runtime.lock'],
  ['launcher/Uninstall.bat'],
  ['launcher/Uninstall.command'],
  ['README.md', 'deploy/README.md'],
  ['.gitignore', 'deploy/gitignore'],
];

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const push = args.includes('--push');
const appDir = path.resolve(import.meta.dirname, '..');
const git = (a, env) => execFileSync('git', a, { cwd: appDir, encoding: 'utf8', env: env ? { ...process.env, ...env } : process.env }).trimEnd();
const die = (m) => {
  console.error(`[deploy] ${m}`);
  process.exit(1);
};

const from = git(['rev-parse', '--verify', `${opt('--from') ?? 'HEAD'}^{commit}`]);
const prefix = git(['rev-parse', '--show-prefix']); // "AsIWrite/" on dev, "" when the app is the repo root
const dirty = git(['status', '--porcelain', '--', ...FILES.map(([dst, src]) => src ?? dst)]);
if (dirty && !opt('--from')) console.warn(`[deploy] 커밋하지 않은 변경은 빠져요 (커밋된 ${from.slice(0, 7)} 기준):\n${dirty}`);

// the game bundle the launcher will download must already be published
const lock = git(['show', `${from}:${prefix}launcher/runtime.lock`]);
const lockVal = (k) => (lock.match(new RegExp(`^${k}=(.*)$`, 'm'))?.[1] ?? '').trim();
const [version, url] = [lockVal('GAME_VERSION'), lockVal('GAME_URL')];
if (!version || !url || !lockVal('GAME_SHA256')) die('launcher/runtime.lock 에 GAME_* 가 없어요. 먼저 npm run release.');
const res = await fetch(url, { method: 'HEAD', redirect: 'follow' }).catch((e) => ({ ok: false, status: String(e) }));
if (!res.ok) die(`게임 묶음이 아직 올라가 있지 않아요 (${res.status}): ${url}\n먼저 gh release create 로 zip을 올리세요.`);

// tree from a temporary index
const index = path.join(os.tmpdir(), `asiwrite-deploy-${process.pid}.index`);
try {
  const env = { GIT_INDEX_FILE: index };
  git(['read-tree', '--empty'], env);
  for (const [dst, src = dst] of FILES) {
    const entry = git(['ls-tree', '--full-tree', from, '--', prefix + src]);
    const m = entry.match(/^(\d+) blob ([0-9a-f]+)\t/);
    if (!m) die(`${src} 이(가) ${from.slice(0, 7)} 에 없어요.`);
    git(['update-index', '--add', '--cacheinfo', `${m[1]},${m[2]},${dst}`], env);
  }
  const tree = git(['write-tree'], env);

  git(['fetch', '-q', 'origin', 'main']);
  const parent = git(['rev-parse', 'origin/main']);
  if (git(['rev-parse', `${parent}^{tree}`]) === tree) {
    console.log(`[deploy] main 이 이미 같아요 (${parent.slice(0, 7)}). 할 일이 없어요.`);
    process.exit(0);
  }
  const extra = opt('-m');
  const msg = `Release ${version} — 내가 쓰는 대로 (As I Write)\n\nLauncher-only package: double-click AsIWrite Launcher.bat (Windows) or AsIWrite Launcher.command\n(macOS). The game bundle comes from the game-v${version} release. Built from dev ${from.slice(0, 7)}.\n${extra ? `\n${extra}\n` : ''}`;
  const commit = execFileSync('git', ['commit-tree', tree, '-p', parent, '-F', '-'], { cwd: appDir, encoding: 'utf8', input: msg }).trim();
  console.log(`[deploy] main 커밋 ${commit.slice(0, 7)} (부모 ${parent.slice(0, 7)}):`);
  for (const [dst] of FILES) console.log(`  ${dst}`);
  if (push) {
    execFileSync('git', ['push', 'origin', `${commit}:refs/heads/main`], { cwd: appDir, stdio: 'inherit' });
    console.log('[deploy] 올렸어요.');
  } else console.log(`올리려면: git push origin ${commit}:refs/heads/main`);
} finally {
  fs.rmSync(index, { force: true });
}
