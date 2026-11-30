// 실험 3단계 — 블라인드 채점 묶음 만들기.
//   node eval/judge-pack.mjs
// 문맥마다 [템플릿 + 각 모델의 문장]을 섞어 A, B, C… 로 붙인다. 누가 썼는지는 judge/key.json 에만 남긴다.
// 문맥에서 [초안] 줄은 뺀다(남기면 템플릿 후보가 바로 드러난다).
//   → judge/items.json             평가자 공통 입력 (모델 이름 없음)
//   → judge/claude/batch-*.md      Claude가 읽고 채점할 묶음 (10문맥씩)
//   → judge/human.csv              사람이 채점할 30문장 (Excel에서 열림)
//   → judge/key.json               정답 표 — 채점이 끝난 뒤 analyze 에서만 연다
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const data = join(here, 'data');
const cases = JSON.parse(readFileSync(join(data, 'cases.json'), 'utf8'));
const outs = readdirSync(join(data, 'out')).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(data, 'out', f), 'utf8')));
const conditions = ['template', ...outs.map((o) => o.key)];
console.log('조건:', conditions.join(', '));

function mulberry32(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(777);
const shuffle = (xs) => xs.map((x) => [rnd(), x]).sort((a, b) => a[0] - b[0]).map((p) => p[1]);
const LETTERS = 'ABCDEFGHIJ';

const items = [], key = {};
for (const c of cases) {
  const cands = conditions.map((cond) => {
    if (cond === 'template') return { cond, text: c.draft };
    const r = outs.find((o) => o.key === cond).results.find((x) => x.id === c.id);
    // 평가는 모델이 실제로 낸 문장(생각 과정만 뗀 첫 줄)으로 — 게임의 검사 통과 여부와 따로 본다
    const text = (r?.text ?? '').split('\n').map((s) => s.trim()).find(Boolean) ?? '';
    return { cond, text: text || '(빈 출력)' };
  });
  const mixed = shuffle(cands);
  const context = c.context.split('\n').filter((l) => !l.startsWith('[초안]')).join('\n');
  items.push({ id: c.id, context, candidates: mixed.map((m, i) => ({ label: LETTERS[i], text: m.text })) });
  key[c.id] = Object.fromEntries(mixed.map((m, i) => [LETTERS[i], m.cond]));
}

const jdir = join(data, 'judge');
mkdirSync(join(jdir, 'claude'), { recursive: true });
writeFileSync(join(jdir, 'items.json'), JSON.stringify(items, null, 1));
writeFileSync(join(jdir, 'key.json'), JSON.stringify({ conditions, key }, null, 1));
for (let b = 0; b < items.length; b += 10) {
  const md = items.slice(b, b + 10).map((it) => `## ${it.id}\n[문맥]\n${it.context}\n\n[후보]\n${it.candidates.map((x) => `${x.label}. ${x.text}`).join('\n')}\n`).join('\n');
  writeFileSync(join(jdir, 'claude', `batch-${String(b / 10 + 1)}.md`), md);
}

// Gemini 웹(사람이 붙여 넣기)용: 채점 기준표 + 10문맥씩. 답은 judge/gemini-answers/batch-N.txt 로 저장 → gemini-import.mjs
const rubric = readFileSync(join(here, 'rubric.md'), 'utf8').trim();
mkdirSync(join(jdir, 'gemini-prompts'), { recursive: true });
mkdirSync(join(jdir, 'gemini-answers'), { recursive: true });
for (let b = 0; b < items.length; b += 10) {
  const chunk = items.slice(b, b + 10);
  const body = chunk.map((it) => `## ${it.id}\n[문맥]\n${it.context}\n\n[후보]\n${it.candidates.map((x) => `${x.label}. ${x.text}`).join('\n')}`).join('\n\n');
  const ids = chunk.map((it) => it.id);
  const prompt = `${rubric}\n\n이번에는 아래 ${chunk.length}개의 문맥(${ids[0]}~${ids.at(-1)})을 각각 따로 평가한다. 문맥마다 위 기준대로 모든 후보를 채점하고, 결과 전체를 JSON 하나로만 출력한다. 설명이나 다른 말은 쓰지 않는다.\n형식: {"${ids[0]}":{"A":{"context":5,"grammar":5,"natural":4,"persona":4,"fabricated":0},"B":{…},…},"${ids[1]}":{…},…}\n\n${body}\n`;
  writeFileSync(join(jdir, 'gemini-prompts', `batch-${b / 10 + 1}.txt`), prompt);
}

// 사람 채점용 30문장: 조건마다 고르게, 문맥은 겹치지 않게
const per = Math.ceil(30 / conditions.length);
const pickedCases = new Set();
const human = [];
for (const cond of conditions) {
  let n = 0;
  for (const it of shuffle(items)) {
    if (n >= per || human.length >= 30) break;
    if (pickedCases.has(it.id)) continue;
    const label = Object.entries(key[it.id]).find(([, v]) => v === cond)[0];
    human.push({ id: it.id, label, context: it.context, text: it.candidates.find((x) => x.label === label).text });
    pickedCases.add(it.id);
    n++;
  }
}
const shuffledHuman = shuffle(human);
const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
const csv = ['번호,문맥,평가할 대사,문맥 적합성(1-5),문장 구조·문법(1-5),자연스러움(1-5),인물성(1-5),지어냄(0/1),메모']
  .concat(shuffledHuman.map((h, i) => [i + 1, q(h.context), q(h.text), '', '', '', '', '', ''].join(',')))
  .join('\r\n');
writeFileSync(join(jdir, 'human.csv'), '﻿' + csv);
writeFileSync(join(jdir, 'human-key.json'), JSON.stringify(shuffledHuman.map((h, i) => ({ n: i + 1, id: h.id, label: h.label })), null, 1));
console.log(`문맥 ${items.length}개 × 후보 ${conditions.length}개 = ${items.length * conditions.length}문장 · Claude 묶음 ${Math.ceil(items.length / 10)}개 · 사람 채점 ${human.length}문장`);
