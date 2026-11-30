// 사람 채점 페이지 만들기: 조건(템플릿 + 모델 7개)마다 2문장씩, 문맥이 겹치지 않게 16문장을 고른다.
//   node eval/human-page.mjs   → data/judge/human-page.html (설문 페이지) · data/judge/human-key.json (정답 표)
// 페이지에는 누가 쓴 문장인지 나오지 않는다. 채점 기준은 eval/rubric.md 와 같다.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const jdir = join(here, 'data', 'judge');
const items = JSON.parse(readFileSync(join(jdir, 'items.json'), 'utf8'));
const { conditions, key } = JSON.parse(readFileSync(join(jdir, 'key.json'), 'utf8'));

function mulberry32(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(4242);
const shuffle = (xs) => xs.map((x) => [rnd(), x]).sort((a, b) => a[0] - b[0]).map((p) => p[1]);

const used = new Set(), picked = [];
for (const cond of conditions) {
  let n = 0;
  for (const it of shuffle(items)) {
    if (n >= 2) break;
    if (used.has(it.id)) continue;
    const label = Object.entries(key[it.id]).find(([, v]) => v === cond)[0];
    const text = it.candidates.find((c) => c.label === label).text;
    if (text === '(빈 출력)') continue;
    picked.push({ id: it.id, label, context: it.context, text });
    used.add(it.id);
    n++;
  }
}
const order = shuffle(picked).map((p, i) => ({ n: `h${String(i + 1).padStart(2, '0')}`, ...p }));
writeFileSync(join(jdir, 'human-key.json'), JSON.stringify(order.map(({ n, id, label }) => ({ n, id, label })), null, 1));
const pageData = order.map(({ n, context, text }) => ({ n, context, text }));
const tpl = readFileSync(join(here, 'human-page.template.html'), 'utf8');
const html = tpl.replace('/*DATA*/[]', JSON.stringify(pageData).replace(/</g, '\\u003c').replace(/�/g, '\\ufffd'));
writeFileSync(join(jdir, 'human-page.html'), html);
console.log(`${order.length}문장 · human-page.html, human-key.json`);
