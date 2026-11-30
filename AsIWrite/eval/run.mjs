// Builds one eval script against the real game code (Vite SSR, no browser) and runs it.
//   node eval/run.mjs capture            → eval/data/cases.json, eval/data/day-lines.json
//   node eval/run.mjs <name> [args…]     any eval/<name>.ts
import { build } from 'vite';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const [name, ...rest] = process.argv.slice(2);
const entry = join(here, `${name}.ts`);
if (!name || !existsSync(entry)) {
  console.log('usage: node eval/run.mjs <script> (eval/<script>.ts)');
  process.exit(1);
}
const out = join(here, '.out');
await build({
  configFile: false,
  logLevel: 'error',
  root: resolve(here, '..'),
  build: { ssr: true, outDir: out, emptyOutDir: false, target: 'node20', rollupOptions: { input: { [name]: entry } } },
});
const p = spawn(process.execPath, [join(out, `${name}.js`), ...rest], { stdio: 'inherit' });
p.on('close', (code) => process.exit(code ?? 0));
