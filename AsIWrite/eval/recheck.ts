// 실험 출력(data/out/*.json)을 지금의 출력 검사(src/ai/validate.ts)로 다시 검사한다. 모델은 다시 돌리지 않는다.
//   node eval/run.mjs recheck
// 실험 당시의 통과 수와 지금의 통과 수, 지금 통과로 바뀐 문장을 보여 준다.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanOutput } from '../src/ai/validate';

const here = dirname(fileURLToPath(import.meta.url).replace(/\.out[\\/].*$/, 'x'));
const cases: { id: string; draft: string; register: 'polite' | 'casual'; names: string[] }[] = JSON.parse(readFileSync(join(here, 'data', 'cases.json'), 'utf8'));
for (const f of readdirSync(join(here, 'data', 'out')).filter((x) => x.endsWith('.json')).sort()) {
  const o = JSON.parse(readFileSync(join(here, 'data', 'out', f), 'utf8'));
  let before = 0, now = 0;
  const changed: string[] = [];
  for (const r of o.results) {
    const c = cases.find((x) => x.id === r.id)!;
    const again = cleanOutput(r.raw, 'line', c.draft, c.register, c.names);
    if (r.clean) before++;
    if (again) now++;
    if (!!again !== !!r.clean) changed.push(`  ${r.id} ${r.clean ? '통과→거절' : '거절→통과'}: ${String(again ?? r.clean).slice(0, 60)}`);
  }
  console.log(`${o.label}: 실험 당시 ${before}/60 → 지금 ${now}/60`);
  if (changed.length) console.log(changed.join('\n'));
}
