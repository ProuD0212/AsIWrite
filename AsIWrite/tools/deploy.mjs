// Builds the release branch (main) from committed files only: the launcher and a player README —
// no source, tests or build config (those live on the dev / source branches).
//
//   node tools/deploy.mjs                 make the main commit and print what --push would do
//   node tools/deploy.mjs --push          tag it, publish the game zip as a GitHub Release (gh), push main
//   node tools/deploy.mjs --from <rev>    take the files from <rev> instead of HEAD
//
// Order on --push: the release tag game-v<version> goes on the NEW launcher-only main commit (so the
// release's "Source code" archives hold only the launcher), the zip from release/ is uploaded to it,
// the download is checked, and only then main is pushed — main never points at a bundle that isn't there.
// The commit is made from git objects (a temporary index), so file modes (+x on the .command / .sh
// launchers) and line endings are exactly what is committed, and the working tree is not touched.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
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
const sha = lockVal('GAME_SHA256');
const tag = `game-v${version}`;
const published = async () => (await fetch(url, { method: 'HEAD', redirect: 'follow' }).catch(() => ({ ok: false }))).ok;
const wasPublished = await published();
const zip = path.join(appDir, 'release', `asiwrite-game-${version}.zip`);
if (!wasPublished) {
  if (!fs.existsSync(zip)) die(`게임 묶음이 GitHub에도 ${path.relative(appDir, zip)} 에도 없어요. 먼저 npm run release.`);
  if (createHash('sha256').update(fs.readFileSync(zip)).digest('hex') !== sha) die(`${path.relative(appDir, zip)} 의 SHA-256 이 runtime.lock 과 달라요. npm run release 를 다시 하고 커밋하세요.`);
}
const winGh = 'C:\\Program Files\\GitHub CLI\\gh.exe';
const gh = process.platform === 'win32' && fs.existsSync(winGh) ? winGh : 'gh';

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
  const run = (cmd, a) => execFileSync(cmd, a, { cwd: appDir, stdio: 'inherit' });
  if (!push) {
    console.log('\n--push 를 붙이면:');
    if (wasPublished) console.log(`  (게임 묶음 ${tag} 는 이미 올라가 있어요)`);
    else {
      console.log(`  git push origin ${commit}:refs/tags/${tag}`);
      console.log(`  gh release create ${tag} "${path.relative(appDir, zip)}" --verify-tag --title "내가 쓰는 대로 ${version}"`);
    }
    console.log(`  git push origin ${commit}:refs/heads/main`);
  } else {
    if (!wasPublished) {
      run('git', ['push', 'origin', `${commit}:refs/tags/${tag}`]); // a new tag, on the launcher-only commit
      const notes = `AsIWrite Launcher가 자동으로 받는 게임 묶음입니다. 직접 받을 필요는 없어요 — 저장소를 받고 \`AsIWrite Launcher.bat\`(Windows) 또는 \`AsIWrite Launcher.command\`(macOS)를 실행하세요.\n\nSHA-256: ${sha}\n`;
      run(gh, ['release', 'create', tag, zip, '--verify-tag', '--title', `내가 쓰는 대로 ${version}`, '--notes', notes]);
      let ok = false;
      for (let i = 0; i < 10 && !(ok = await published()); i++) await new Promise((r) => setTimeout(r, 3000));
      if (!ok) die(`릴리스는 만들었지만 ${url} 이(가) 아직 받아지지 않아요. 확인한 뒤 main 은 직접 올리세요: git push origin ${commit}:refs/heads/main`);
    }
    run('git', ['push', 'origin', `${commit}:refs/heads/main`]);
    console.log('[deploy] 올렸어요.');
  }
} finally {
  fs.rmSync(index, { force: true });
}
