// Gemini 웹에서 받은 채점 답(judge/gemini-answers/batch-N.txt)을 모아 judge/gemini.json 으로.
//   node eval/gemini-import.mjs "Gemini 3 Pro (웹, Google AI Pro)"     ← 쓴 모델 이름을 기록
// 답 파일에 ```json 울타리나 앞뒤 말이 있어도 첫 { 부터 마지막 } 까지를 읽는다. 빠진 문맥·후보·항목은 알려 준다.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const jdir = join(here, 'data', 'judge');
const items = JSON.parse(readFileSync(join(jdir, 'items.json'), 'utf8'));
const model = process.argv[2] ?? 'Gemini (웹)';
const dir = join(jdir, 'gemini-answers');
const scores = {};
for (const f of existsSync(dir) ? readdirSync(dir).filter((x) => /\.(txt|json)$/.test(x)).sort() : []) {
  const raw = readFileSync(join(dir, f), 'utf8');
  const s = raw.indexOf('{'), e = raw.lastIndexOf('}');
  try {
    Object.assign(scores, JSON.parse(raw.slice(s, e + 1)));
    console.log(`${f} ✓`);
  } catch (err) {
    console.log(`${f}: JSON을 읽지 못했어요 (${err.message})`);
  }
}
const problems = [];
for (const it of items) {
  const sc = scores[it.id];
  if (!sc) { problems.push(`${it.id}: 없음`); continue; }
  for (const c of it.candidates) {
    const x = sc[c.label];
    if (!x) problems.push(`${it.id} ${c.label}: 없음`);
    else for (const k of ['context', 'grammar', 'natural', 'persona']) if (!Number.isInteger(x[k]) || x[k] < 1 || x[k] > 5) problems.push(`${it.id} ${c.label} ${k}: ${x[k]}`);
  }
}
const ok = items.filter((it) => scores[it.id]).length;
writeFileSync(join(jdir, 'gemini.json'), JSON.stringify({ model, scores }, null, 1));
console.log(`문맥 ${ok}/${items.length} 읽음 · 모델 ${model}`);
if (problems.length) console.log('확인할 것:\n' + problems.slice(0, 20).join('\n'));
