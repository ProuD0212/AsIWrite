// 실험 1단계 — 평가 문장 모으기.
// 실제 게임 세계를 헤드리스로 하루씩 돌리면서, 게임이 이야기꾼에게 보내는 대사 요청(StoryRequest)을
// 문맥(화자·상대·관계·말투·때·장소·의도·앞 대화)과 초안 그대로 가로챈다. 이야기꾼은 연결하지 않으므로
// 모든 대사는 템플릿으로 나간다(= "AI 없음" 조건).
//   → eval/data/day-lines.json  하루 동안 나온 모든 템플릿 대사 (반복률 측정용)
//   → eval/data/cases.json      평가용 60개: 같은 요청을 내장 모델용(local)·API용(api) 프롬프트로
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { World, givenName, type StoryRequest } from '../src/engine/World';
import { linePrompt } from '../src/ai/prompts';

const here = dirname(fileURLToPath(import.meta.url).replace(/\.out[\\/].*$/, 'x'));
const dataDir = join(here, 'data');
mkdirSync(dataDir, { recursive: true });

// 결과를 다시 만들 수 있도록 무작위를 고정
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Captured = {
  world: string;
  draft: string;
  skeleton: string; // 이름을 ○○로 바꾼 초안 (같은 템플릿인지 보려고)
  register: 'polite' | 'casual' | 'solo';
  names: string[];
  speaker: string;
  listener?: string;
  topic?: string;
  intent?: string;
  history: { name: string; text: string }[];
  context: string; // 평가자에게 보여 줄 문맥 (프롬프트의 사용자 메시지에서 마지막 줄을 뺀 것)
  local: { role: string; content: string }[];
  api: { role: string; content: string }[];
  minute: number;
};

const WORLDS: { id: string; context: string; seed: number }[] = [
  { id: 'seoul-a', context: '현대 서울', seed: 11 },
  { id: 'seoul-b', context: '현대 서울', seed: 23 },
  { id: 'fantasy', context: '중세 판타지', seed: 37 },
];

const all: Captured[] = [];
const kinds = new Map<string, number>();
const DAYS = 4;
const dayLines: { world: string; minute: number; text: string; skeleton: string }[] = [];

for (const W of WORLDS) {
  const rnd = mulberry32(W.seed);
  const realRandom = Math.random;
  Math.random = rnd; // 세계 생성과 진행도 같은 씨앗으로
  const w = World.createWith({ context: W.context, weather: 'clear', wills: 10, places: 7, animals: 2 });
  const people = () => w.agents.filter((a) => a.kind === 'person');
  const skeletonOf = (t: string) => {
    let s = t;
    for (const a of w.agents) {
      for (const n of [a.name, givenName(a.name)]) if (n && n.length >= 2) s = s.split(n).join('○○');
    }
    return s;
  };
  World.storyHook = (r: StoryRequest) => {
    const kk = `${r.kind}${r.listener ? '' : '(혼자)'}${r.draft.startsWith('(') ? '(행동)' : ''}`;
    kinds.set(kk, (kinds.get(kk) ?? 0) + 1);
    if (r.kind === 'line' && !r.draft.startsWith('(')) {
      const register = r.listener ? (w.speaksCasually(r.speaker, r.listener) ? 'casual' : 'polite') : undefined;
      const local = linePrompt(w, r.speaker, r.listener, r.draft, r.topic, register, r.history, { intent: r.intent, free: false });
      const api = linePrompt(w, r.speaker, r.listener, r.draft, r.topic, register, r.history, { intent: r.intent, free: true });
      const user = local[local.length - 1].content.split('\n').filter((l) => l !== '다듬은 대사:').join('\n');
      const sk = skeletonOf(r.draft);
      all.push({
        world: W.id, draft: r.draft, skeleton: sk, register: register ?? 'solo',
        names: r.listener ? [r.listener.name, givenName(r.listener.name)] : [],
        speaker: r.speaker.name, listener: r.listener?.name, topic: r.topic, intent: r.intent, history: r.history ?? [],
        context: user, local, api, minute: Math.round(w.meta.minutes),
      });
      dayLines.push({ world: W.id, minute: Math.round(w.meta.minutes), text: r.draft, skeleton: sk });
    }
    r.fail?.(); // 이야기꾼 없음 → 템플릿 그대로
  };
  const start = w.meta.minutes;
  let steps = 0;
  while (w.meta.minutes < start + DAYS * 24 * 60 && steps < 12_000_000) {
    w.update(0.05);
    steps++;
  }
  Math.random = realRandom;
  console.log(`${W.id}: ${people().length}명, ${DAYS}일 동안 대사 요청 ${all.filter((c) => c.world === W.id).length}개`);
}
World.storyHook = null;
console.log('요청 종류:', Object.fromEntries(kinds));

// ── 평가용 60개 고르기: 말투별로 고르게, 같은 화자·같은 템플릿은 되도록 피하고,
//    "같은 템플릿, 다른 문맥" 짝 5쌍(10개)을 일부러 넣는다 ──
const rnd = mulberry32(2026);
const shuffle = <T>(xs: T[]) => xs.map((x) => [rnd(), x] as const).sort((a, b) => a[0] - b[0]).map((p) => p[1]);
const picked: Captured[] = [];
const usedSk = new Set<string>();
const key = (c: Captured) => `${c.world}|${c.speaker}|${c.skeleton}`;

// 1) 짝: 서로 다른 화자·말투로 2번 이상 나온 템플릿
const bySk = new Map<string, Captured[]>();
for (const c of all) bySk.set(c.skeleton, [...(bySk.get(c.skeleton) ?? []), c]);
const pairable = shuffle([...bySk.entries()].filter(([, cs]) => new Set(cs.map((c) => `${c.speaker}|${c.register}`)).size >= 2));
for (const [sk, cs] of pairable.slice(0, 5)) {
  const a = shuffle(cs)[0];
  const b = shuffle(cs).find((c) => c.speaker !== a.speaker || c.register !== a.register)!;
  picked.push(a, b);
  usedSk.add(sk);
}
// 2) 나머지: 존댓말 26 · 반말 24 (짝 포함 합계 60). 대사 요청은 늘 상대가 있어 혼잣말은 없다.
const want: Record<Captured['register'], number> = { polite: 26, casual: 24, solo: 0 };
for (const reg of ['polite', 'casual', 'solo'] as const) {
  const pool = shuffle(all.filter((c) => c.register === reg && !usedSk.has(c.skeleton)));
  const perSpeaker = new Map<string, number>();
  for (const c of pool) {
    if (want[reg] <= 0) break;
    if (usedSk.has(c.skeleton)) continue;
    const n = perSpeaker.get(c.speaker) ?? 0;
    if (n >= 4) continue;
    picked.push(c);
    usedSk.add(c.skeleton);
    perSpeaker.set(c.speaker, n + 1);
    want[reg]--;
  }
}
const cases = picked.map((c, i) => ({ id: `c${String(i + 1).padStart(2, '0')}`, pair: i < 10 ? `p${Math.floor(i / 2) + 1}` : undefined, ...c }));
console.log(`평가용 ${cases.length}개 (존댓말 ${cases.filter((c) => c.register === 'polite').length} · 반말 ${cases.filter((c) => c.register === 'casual').length} · 혼잣말 ${cases.filter((c) => c.register === 'solo').length}, 짝 ${cases.filter((c) => c.pair).length})`);
void key;

writeFileSync(join(dataDir, 'day-lines.json'), JSON.stringify(dayLines, null, 1));
writeFileSync(join(dataDir, 'cases.json'), JSON.stringify(cases, null, 1));

// 하루 동안의 템플릿 반복 (AI 없음 조건)
for (const W of WORLDS) {
  const ls = dayLines.filter((l) => l.world === W.id);
  const seenT = new Set<string>(), seenS = new Set<string>();
  let repT = 0, repS = 0;
  for (const l of ls) {
    if (seenT.has(l.text)) repT++;
    if (seenS.has(l.skeleton)) repS++;
    seenT.add(l.text);
    seenS.add(l.skeleton);
  }
  console.log(`${W.id}: 대사 ${ls.length}줄 · 똑같은 문장 반복 ${((repT / ls.length) * 100).toFixed(1)}% · 이름만 다른 같은 템플릿 반복 ${((repS / ls.length) * 100).toFixed(1)}% · 서로 다른 템플릿 ${seenS.size}개`);
}
