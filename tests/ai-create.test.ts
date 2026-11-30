// "이야기꾼이 새 윌 만들기": a spawned Will is rewritten from the storyteller's answer — the game must
// keep running (no hang), the Will must stay drawable, and odd answers must be survived.
import { World } from '../src/engine/World';
import { Game } from '../src/engine/Game';
import type { StoryRequest } from '../src/engine/World';

let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => (c ? pass++ : fail++, console.log(c ? 'PASS' : 'FAIL', m));

const answers = [
  // a normal answer
  '[이름] 한서윤\n[외형] 짧은 단발머리, 노란 우비, 동그란 안경\n[직업] 바리스타\n[애착 물건] 낡은 필름 카메라\n[성향 및 특성]\n- 비 오는 날을 좋아한다\n- 낯을 가리지만 다정하다\n- 커피 향에 예민하다',
  // the new name contains the old one / empty fields / English bits / very long lines
  '[이름] {OLD}님\n[외형]\n[직업] Barista\n[애착 물건] ' + '아주 '.repeat(30) + '긴 물건\n[성향 및 특성]\n- a\n- b',
  // no sheet at all
  '죄송하지만 그 요청은 도와드릴 수 없어요.',
  // the same name as someone else
  '[이름] {OTHER}\n[외형] 긴 생머리\n[직업] 학생\n[애착 물건] 일기장\n[성향 및 특성]\n- 조용하다\n- 책을 좋아한다\n- 고양이를 좋아한다',
];

for (const [i, ans] of answers.entries()) {
  const w = World.createWith({ context: '현대 서울', weather: 'clear', wills: 4, places: 4, animals: 0 });
  const g = new Game(w);
  const other = w.agents.find((a) => a.kind === 'person')!;
  const prevHook = World.storyHook, prevAi = World.aiCreate;
  World.aiCreate = true;
  let asked = 0;
  World.storyHook = (r: StoryRequest) => {
    if (r.kind !== 'profile') return r.fail?.();
    asked++;
    // the answer arrives a moment later, like a real API
    setTimeout(() => r.apply(ans.replace('{OLD}', r.speaker.name).replace('{OTHER}', other.name)), 5);
  };
  const n0 = w.agents.length;
  const res = g.dispatch({ type: 'SPAWN_ENTITY', entity: { kind: 'person' } });
  await new Promise((r) => setTimeout(r, 30));
  const t0 = Date.now();
  for (let k = 0; k < 400; k++) w.update(0.05);
  const ms = Date.now() - t0;
  const spawned = w.agents.slice(n0)[0];
  ok(res.ok && asked === 1 && !!spawned, `answer ${i + 1}: spawned and asked the storyteller (${spawned?.name})`);
  ok(ms < 4000, `answer ${i + 1}: 20 s of game time still runs (${ms} ms)`);
  ok(!!spawned?.layers && typeof spawned.layers.bodyScale === 'number', `answer ${i + 1}: still has a drawable look`);
  ok(new Set(w.agents.map((a) => a.name)).size === w.agents.length, `answer ${i + 1}: names stay unique`);
  World.storyHook = prevHook;
  World.aiCreate = prevAi;
}
console.log(`=== ${pass} passed, ${fail} failed ===`);
process.exit(0);
