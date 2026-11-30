// 실험 4단계 — 분석.   node eval/run.mjs analyze
// 입력: data/cases.json · data/day-lines.json · data/out/*.json · data/judge/{key,claude,gemini}.json · data/judge/human.csv(채운 것)
// 출력: data/results.json (보고서 표·그래프의 원자료) + 화면 요약
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { soundsPolite, wrongNameAddressed } from '../src/ai/validate';

const here = dirname(fileURLToPath(import.meta.url).replace(/\.out[\\/].*$/, 'x'));
const data = join(here, 'data');
const J = (p: string) => JSON.parse(readFileSync(join(data, p), 'utf8'));
type Case = { id: string; pair?: string; draft: string; register: 'polite' | 'casual'; names: string[] };
type Out = { key: string; label: string; results: { id: string; text: string; clean: string | null; rejected: string | null; ms: number }[] };
const cases: Case[] = J('cases.json');
const outs: Out[] = readdirSync(join(data, 'out')).filter((f) => f.endsWith('.json')).map((f) => J(join('out', f)));
const { conditions, key } = J('judge/key.json') as { conditions: string[]; key: Record<string, Record<string, string>> };
const LABEL: Record<string, string> = { template: '템플릿 (AI 없음)', ...Object.fromEntries(outs.map((o) => [o.key, o.label])) };
const textOf = (cond: string, id: string) => {
  if (cond === 'template') return cases.find((c) => c.id === id)!.draft;
  const r = outs.find((o) => o.key === cond)!.results.find((x) => x.id === id);
  return (r?.text ?? '').split('\n').map((s) => s.trim()).find(Boolean) ?? '';
};

// ── 통계 도구 ──
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** 95% 부트스트랩 신뢰구간 (문맥 단위로 다시 뽑기) */
function ci(xs: number[], seed = 1): [number, number] {
  const r = rng(seed), B = 2000, ms: number[] = [];
  for (let b = 0; b < B; b++) {
    let s = 0;
    for (let i = 0; i < xs.length; i++) s += xs[Math.floor(r() * xs.length)];
    ms.push(s / xs.length);
  }
  ms.sort((a, b) => a - b);
  return [ms[Math.floor(B * 0.025)], ms[Math.floor(B * 0.975)]];
}
const pearson = (a: number[], b: number[]) => {
  const ma = mean(a), mb = mean(b);
  let n = 0, da = 0, db = 0;
  for (let i = 0; i < a.length; i++) {
    n += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return n / Math.sqrt(da * db || 1);
};
const ranks = (xs: number[]) => {
  const idx = xs.map((x, i) => [x, i] as const).sort((p, q) => p[0] - q[0]);
  const r = new Array(xs.length);
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return r as number[];
};
const spearman = (a: number[], b: number[]) => pearson(ranks(a), ranks(b));
/** 가중 카파 (1~5점, 이차 가중) */
function qwk(a: number[], b: number[]) {
  const K = 5, O = Array.from({ length: K }, () => new Array(K).fill(0));
  a.forEach((x, i) => O[x - 1][b[i] - 1]++);
  const ha = new Array(K).fill(0), hb = new Array(K).fill(0);
  a.forEach((x) => ha[x - 1]++);
  b.forEach((x) => hb[x - 1]++);
  let num = 0, den = 0;
  for (let i = 0; i < K; i++) for (let j = 0; j < K; j++) {
    const w = ((i - j) ** 2) / ((K - 1) ** 2), E = (ha[i] * hb[j]) / a.length;
    num += w * O[i][j];
    den += w * E;
  }
  return 1 - num / (den || 1);
}

// ── 1. 자동 지표 ──
const T = await import('@huggingface/transformers');
T.env.cacheDir = process.env.MODEL_CACHE ?? resolve(here, '..', '..', '..', 'model-cache');
T.env.allowRemoteModels = false;
const embed = await T.pipeline('feature-extraction', 'jhgan/ko-sroberta-multitask', { dtype: 'fp32', device: 'cpu' });
const vecCache = new Map<string, number[]>();
async function vec(t: string) {
  if (!vecCache.has(t)) vecCache.set(t, Array.from((await embed(t, { pooling: 'mean', normalize: true })).data as Float32Array));
  return vecCache.get(t)!;
}
const cos = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);

const auto: Record<string, object> = {};
for (const cond of conditions) {
  const rows = [];
  for (const c of cases) {
    const t = textOf(cond, c.id);
    const r = cond === 'template' ? null : outs.find((o) => o.key === cond)!.results.find((x) => x.id === c.id)!;
    const regOk = c.register === 'polite' ? soundsPolite(t) : !t.split(/(?<=[.!?…~])\s+/).map((x) => x.replace(/[\s.!?…~"”')]+$/u, '')).filter(Boolean).every((x) => /(요|니다|니까|세요|시오)$/.test(x));
    rows.push({
      pass: cond === 'template' ? 1 : r!.clean ? 1 : 0,
      reg: regOk ? 1 : 0,
      nameErr: wrongNameAddressed(t, [...c.names, ...[...c.draft.matchAll(/([가-힣]{1,4})\s?씨/g)].map((m) => m[1])]) ? 1 : 0,
      sim: t ? cos(await vec(c.draft), await vec(t)) : 0,
      len: t.length,
      ms: r?.ms ?? 0,
      rejected: r?.rejected ?? null,
    });
  }
  const reasons: Record<string, number> = {};
  for (const x of rows) if (x.rejected) reasons[x.rejected] = (reasons[x.rejected] ?? 0) + 1;
  auto[cond] = {
    passRate: mean(rows.map((x) => x.pass)),
    registerOk: mean(rows.map((x) => x.reg)),
    nameError: mean(rows.map((x) => x.nameErr)),
    simToDraft: mean(rows.map((x) => x.sim)),
    length: mean(rows.map((x) => x.len)),
    msPerLine: mean(rows.map((x) => x.ms)),
    rejectReasons: reasons,
  };
}

// 같은 초안·다른 문맥 짝: 두 문장이 얼마나 다른가 (1 = 똑같음)
const pairs = [...new Set(cases.filter((c) => c.pair).map((c) => c.pair!))];
const pairSim: Record<string, number> = {};
for (const cond of conditions) {
  const s = [];
  for (const p of pairs) {
    const [a, b] = cases.filter((c) => c.pair === p);
    s.push(cos(await vec(textOf(cond, a.id) || '-'), await vec(textOf(cond, b.id) || '-')));
  }
  pairSim[cond] = mean(s);
}

// 템플릿만 쓸 때 하루 동안의 반복
const day: { world: string; text: string; skeleton: string }[] = J('day-lines.json');
const rep = { lines: day.length, exact: 0, skeleton: 0 };
for (const w of new Set(day.map((d) => d.world))) {
  const seenT = new Set<string>(), seenS = new Set<string>();
  for (const l of day.filter((d) => d.world === w)) {
    if (seenT.has(l.text)) rep.exact++;
    if (seenS.has(l.skeleton)) rep.skeleton++;
    seenT.add(l.text);
    seenS.add(l.skeleton);
  }
}

// ── 2. 평가자 점수 ──
const CRIT = ['context', 'grammar', 'natural', 'persona'] as const;
type Score = Record<(typeof CRIT)[number], number> & { fabricated: number };
const judges: Record<string, Record<string, Record<string, Score>>> = {};
for (const j of ['claude', 'gemini']) if (existsSync(join(data, 'judge', `${j}.json`))) judges[j] = J(`judge/${j}.json`).scores;
// 조건별로 다시 묶기: byCond[judge][cond][caseId] = Score
const byCond: Record<string, Record<string, Record<string, Score>>> = {};
for (const [j, sc] of Object.entries(judges)) {
  byCond[j] = Object.fromEntries(conditions.map((c) => [c, {}]));
  for (const [id, labels] of Object.entries(sc)) for (const [lab, s] of Object.entries(labels)) byCond[j][key[id][lab]][id] = s;
}
const overall = (s: Score) => mean(CRIT.map((k) => s[k]));
const judged: Record<string, object> = {};
for (const [j, bc] of Object.entries(byCond)) {
  judged[j] = Object.fromEntries(conditions.map((cond) => {
    const ids = Object.keys(bc[cond]);
    const per = Object.fromEntries(CRIT.map((k) => {
      const xs = ids.map((id) => bc[cond][id][k]);
      return [k, { mean: mean(xs), ci: ci(xs, 7) }];
    }));
    const ov = ids.map((id) => overall(bc[cond][id]));
    // 실제 화면 기준: 게임 검사에서 거절되면 플레이어는 템플릿을 본다
    const eff = ids.map((id) => {
      const r = cond === 'template' ? null : outs.find((o) => o.key === cond)!.results.find((x) => x.id === id)!;
      return r && !r.clean ? overall(bc.template[id]) : overall(bc[cond][id]);
    });
    const win = ids.filter((id) => overall(bc[cond][id]) > overall(bc.template[id])).length / Math.max(1, ids.length);
    return [cond, { n: ids.length, ...per, overall: { mean: mean(ov), ci: ci(ov, 9) }, onScreen: { mean: mean(eff), ci: ci(eff, 11) }, winVsTemplate: win, fabricated: mean(ids.map((id) => bc[cond][id].fabricated ?? 0)) }];
  }));
}

// 평가자끼리 일치도
let agreement: object | null = null;
if (byCond.claude && byCond.gemini) {
  const a: number[] = [], b: number[] = [];
  const perCrit: Record<string, { qwk: number; spearman: number }> = {};
  for (const k of CRIT) {
    const xa: number[] = [], xb: number[] = [];
    for (const cond of conditions) for (const id of Object.keys(byCond.claude[cond])) if (byCond.gemini[cond][id]) {
      xa.push(byCond.claude[cond][id][k]);
      xb.push(byCond.gemini[cond][id][k]);
    }
    perCrit[k] = { qwk: qwk(xa, xb), spearman: spearman(xa, xb) };
  }
  for (const cond of conditions) for (const id of Object.keys(byCond.claude[cond])) if (byCond.gemini[cond][id]) {
    a.push(overall(byCond.claude[cond][id]));
    b.push(overall(byCond.gemini[cond][id]));
  }
  const condMeans = (j: string) => conditions.map((c) => mean(Object.values(byCond[j][c]).map(overall)));
  // 자기 문장 편애: Gemini 평가자 − Claude 평가자 점수 차이를, Gemini가 쓴 문장과 나머지로 나누어 비교
  const diff = (cond: string) => mean(Object.keys(byCond.claude[cond]).filter((id) => byCond.gemini[cond][id]).map((id) => overall(byCond.gemini[cond][id]) - overall(byCond.claude[cond][id])));
  agreement = {
    n: a.length, pearson: pearson(a, b), spearman: spearman(a, b), perCriterion: perCrit,
    conditionRankSpearman: spearman(condMeans('claude'), condMeans('gemini')),
    geminiMinusClaude: Object.fromEntries(conditions.map((c) => [c, diff(c)])),
  };
}

// 사람 채점 (설문 페이지 eval/human-page.mjs → data/judge/human.json, 정답 표 human-key.json)
let human: object | null = null;
if (existsSync(join(data, "judge", "human.json")) && existsSync(join(data, "judge", "human-key.json"))) {
  const hk: { n: string; id: string; label: string }[] = J("judge/human-key.json");
  const hs: Record<string, Score> = J("judge/human.json");
  const rows = hk.filter((m) => hs[m.n] && CRIT.every((k) => Number.isInteger(hs[m.n][k])));
  const vs = (j: string, pick: (s: Score) => number) => {
    const h: number[] = [], o: number[] = [];
    for (const m of rows) { const js = judges[j]?.[m.id]?.[m.label]; if (js) { h.push(pick(hs[m.n])); o.push(pick(js)); } }
    return h.length ? { spearman: spearman(h, o), pearson: pearson(h, o), meanDiff: mean(o) - mean(h) } : null;
  };
  const perCriterion = Object.fromEntries(CRIT.map((k) => [k, { claude: vs("claude", (s) => s[k]), gemini: vs("gemini", (s) => s[k]) }]));
  // 평가자 둘의 평균과 사람
  const both = (() => {
    const h: number[] = [], o: number[] = [];
    for (const m of rows) { const c = judges.claude?.[m.id]?.[m.label], g = judges.gemini?.[m.id]?.[m.label]; if (c && g) { h.push(overall(hs[m.n])); o.push((overall(c) + overall(g)) / 2); } }
    return h.length ? { spearman: spearman(h, o), pearson: pearson(h, o) } : null;
  })();
  // 문맥 단위 사람 점수 vs 조건: 사람만으로 본 조건별 평균 (조건당 2문장이라 참고용)
  const byCondHuman = Object.fromEntries(conditions.map((c) => [c, mean(rows.filter((m) => key[m.id][m.label] === c).map((m) => overall(hs[m.n])))]));
  human = { n: rows.length, overall: { claude: vs("claude", overall), gemini: vs("gemini", overall), judgesMean: both }, perCriterion, byCondHuman };
}

const results = { conditions: conditions.map((c) => ({ key: c, label: LABEL[c] })), auto, pairSim, repetition: rep, judged, agreement, human };
writeFileSync(join(data, 'results.json'), JSON.stringify(results, null, 1));

// ── 요약 출력 ──
const f = (x: number, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : '-');
console.log('\n[자동 지표]  조건 · 검사 통과 · 말투 준수 · 이름 오류 · 초안과 의미 유사도 · 길이 · 문장당 초');
for (const c of conditions) {
  const a = auto[c] as Record<string, number>;
  console.log(`${LABEL[c].padEnd(28)} ${f(a.passRate * 100, 0)}% · ${f(a.registerOk * 100, 0)}% · ${f(a.nameError * 100, 0)}% · ${f(a.simToDraft)} · ${f(a.length, 0)}자 · ${f(a.msPerLine / 1000, 1)}s`);
}
console.log(`\n[같은 초안·다른 문맥 ${pairs.length}쌍] 두 문장의 의미 유사도 (1 = 같은 말)`);
for (const c of conditions) console.log(`${LABEL[c].padEnd(28)} ${f(pairSim[c])}`);
console.log(`\n[템플릿만 쓸 때 ${rep.lines}줄] 똑같은 문장 반복 ${f((rep.exact / rep.lines) * 100, 1)}% · 같은 템플릿 반복 ${f((rep.skeleton / rep.lines) * 100, 1)}%`);
for (const [j, res] of Object.entries(judged)) {
  console.log(`\n[${j} 평가] 조건 · 문맥 · 문법 · 자연 · 인물 · 종합 [95% CI] · 실제 화면 · 템플릿보다 나음 · 지어냄`);
  for (const c of conditions) {
    const r = (res as Record<string, Record<string, { mean: number; ci: number[] } & number>>)[c];
    console.log(`${LABEL[c].padEnd(28)} ${CRIT.map((k) => f(r[k].mean)).join(' · ')} · ${f(r.overall.mean)} [${f(r.overall.ci[0])}, ${f(r.overall.ci[1])}] · ${f(r.onScreen.mean)} · ${f((r.winVsTemplate as unknown as number) * 100, 0)}% · ${f((r.fabricated as unknown as number) * 100, 0)}%`);
  }
}
if (agreement) console.log('\n[평가자 일치도]', JSON.stringify(agreement, (k, v) => (typeof v === 'number' ? +v.toFixed(3) : v)));
if (human) console.log('\n[사람 vs 평가자]', JSON.stringify(human, (k, v) => (typeof v === 'number' ? +v.toFixed(3) : v)));
