// Draw every kind of Will through drawAgent with a stand-in canvas: no combination of looks, facing or
// pose may throw (a throw inside the render loop used to stop the whole game).
import { drawAgent } from '../src/engine/render/drawAgent';
import { parseAppearance } from '../src/engine/appearance';
import { randomAppearance } from '../src/presets/traitPools';
import type { Agent, AppearanceLayers, Facing, Gender } from '../src/engine/types';

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => (c ? pass++ : fail++, console.log(c ? 'PASS' : 'FAIL', m));

// a 2D context that accepts every call and returns harmless values
const grad = { addColorStop() {} };
const ctx: any = new Proxy(
  {},
  {
    get(_t, k) {
      if (k === 'canvas') return { width: 64, height: 64 };
      if (k === 'measureText') return () => ({ width: 10 });
      if (k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern') return () => grad;
      if (k === 'getImageData') return () => ({ data: new Uint8ClampedArray(64 * 64 * 4) });
      if (k === 'getTransform') return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
      return typeof k === 'string' && /^[a-z]/.test(k) && !/Style|Width|Alpha|font|Operation|Smoothing|Align|Baseline|Cap|Join|Dash|Offset|Blur|Color|filter|direction/.test(k) ? () => {} : undefined;
    },
    set: () => true,
  },
);

const HAIR = ['short', 'bob', 'long', 'ponytail', 'twintails', 'messy', 'bald', 'bun', 'braid', 'curly', 'sidePart', 'spiky', 'wavy', 'buzz'] as const;
const OUTFIT = ['casual', 'suit', 'uniform', 'cloak', 'armor', 'raincoat', 'hoodie', 'dress', 'apron'] as const;
const BOTTOM = ['pants', 'skirt', 'longSkirt', 'shorts'] as const;
const HEAD = ['none', 'beret', 'crown', 'hood', 'catEars', 'helmet', 'starPin', 'cap', 'ribbon'] as const;
const FACE = ['none', 'glasses', 'sunglasses', 'eyepatch', 'blush', 'beard'] as const;
const PROP = ['none', 'guitarCase', 'greatsword', 'backpack', 'umbrella', 'book', 'staff', 'briefcase'] as const;
const FACINGS: Facing[] = ['down', 'left', 'up', 'right'];

const poses = [
  { moving: true, ai: { mode: 'wander', path: [{ x: 1, y: 1 }], pathIndex: 0 } },
  { moving: false, ai: { mode: 'idle', path: [], pathIndex: 0 } },
  { moving: false, ai: { mode: 'chat', path: [], pathIndex: 0 }, bubble: { text: '안녕', born: 0, life: 3 } },
  { moving: false, ai: { mode: 'visit', working: true, path: [], pathIndex: 0 } },
  { moving: false, ai: { mode: 'visit', sleeping: true, path: [], pathIndex: 0 } },
  { moving: false, ai: { mode: 'break', path: [], pathIndex: 0 } },
];

let drawn = 0;
const errors = new Map<string, string>();
const tryDraw = (L: AppearanceLayers, label: string, withId = true) => {
  for (const f of FACINGS)
    for (const [pi, p] of poses.entries())
      for (const seated of [false, true]) {
        const a = { ...(withId ? { id: 'w' + drawn } : {}), kind: 'person', layers: L, x: 10, y: 10, facing: f, animPhase: drawn * 0.37, mood: [10, 50, 90][drawn % 3], persona: { energy: 0.2 }, emote: undefined, ...p } as unknown as Agent;
        try {
          drawAgent(ctx, a, { t: drawn * 0.1, seated, raining: drawn % 5 === 0, selected: drawn % 7 === 0, hovered: false });
          drawn++;
        } catch (e) {
          const msg = String((e as Error)?.message ?? e);
          if (!errors.has(msg)) errors.set(msg, `${label} · ${f} · pose ${pi}${seated ? ' · seated' : ''}`);
        }
      }
};

// every value of every layer, on a base look
const base = parseAppearance('평범한 옷', 'person', 'base', '윌', 'other');
for (const h of HAIR) tryDraw({ ...base, hairShape: h }, `hair ${h}`);
for (const o of OUTFIT) for (const b of BOTTOM) tryDraw({ ...base, outfitStyle: o, bottom: b }, `outfit ${o}/${b}`);
for (const h of HEAD) tryDraw({ ...base, headgear: h }, `headgear ${h}`);
for (const f of FACE) tryDraw({ ...base, faceAcc: f }, `face ${f}`);
for (const p of PROP) tryDraw({ ...base, prop: p }, `prop ${p}`);
// generated looks for every world and gender (what the spawn window and the storyteller produce)
const worlds = ['현대 서울', '중세 판타지 왕국', '포스트 아포칼립스', '사이버펑크 도시', '학원물 학교', '해적 항구', '우주 정거장', '조선 시대', '고양이들이 다스리는 왕국'];
for (const w of worlds)
  for (const g of ['female', 'male', 'other'] as Gender[])
    for (let s = 0; s < 12; s++) {
      const text = randomAppearance(w, 'person', '윌', s * 7919 + 13, g);
      tryDraw(parseAppearance(text, 'person', `${w}${g}${s}`, '윌', g), `${w}/${g}: "${text}"`);
    }
// stand-ins without an id or a path (the spawn preview and the placement ghost)
tryDraw(base, 'stand-in without id', false);

ok(errors.size === 0, `${drawn} draws without an error${errors.size ? ':\n  ' + [...errors].map(([m, w]) => `${m}  ← ${w}`).join('\n  ') : ''}`);
console.log(`=== ${pass} passed, ${fail} failed ===`);
