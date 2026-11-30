// 실험 2단계 — 같은 60개 요청을 각 모델에게 다시 쓰게 한다.
//   node eval/run.mjs generate <모델 키> [cpu|dml]
//   내장 모델: gemma4 · qwen35 · gemma3 · exaone · qwen25   (Node + ONNX, 게임과 같은 프롬프트·생성 설정)
//   API 모델:  gemini · groq                                (게임과 같은 모델 고르기 규칙, '자유롭게 다시 쓰기' 프롬프트)
// 결과: eval/data/out/<키>.json — 원문(raw), 게임의 출력 검사 결과(clean / 거절 이유), 걸린 시간.
// API 키는 환경 변수 GEMINI_API_KEY / GROQ_API_KEY 또는 %USERPROFILE%\.asiwrite-eval.env 에서 읽고, 출력하지 않는다.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanOutput, looksBroken, soundsPolite, stripThinking, wrongNameAddressed } from '../src/ai/validate';

const here = dirname(fileURLToPath(import.meta.url).replace(/\.out[\\/].*$/, 'x'));
const cases: { id: string; draft: string; register: 'polite' | 'casual'; names: string[]; local: Msg[]; api: Msg[] }[] =
  JSON.parse(readFileSync(join(here, 'data', 'cases.json'), 'utf8'));
type Msg = { role: string; content: string };

const LOCAL: Record<string, { repo: string; dtype: string; label: string }> = {
  gemma4: { repo: 'onnx-community/gemma-4-E2B-it-ONNX', dtype: 'q4', label: 'Gemma 4 E2B' },
  qwen35: { repo: 'onnx-community/Qwen3.5-2B-ONNX', dtype: 'q4', label: 'Qwen3.5 2B' },
  gemma3: { repo: 'onnx-community/gemma-3-1b-it-ONNX', dtype: 'q4', label: 'Gemma 3 1B' },
  exaone: { repo: 'onnx-community/EXAONE-3.5-2.4B-Instruct', dtype: 'q4', label: 'EXAONE 3.5 2.4B' },
  qwen25: { repo: 'onnx-community/Qwen2.5-0.5B-Instruct', dtype: 'q8', label: 'Qwen2.5 0.5B' },
};
const [key, deviceArg] = process.argv.slice(2);
if (!key || (!LOCAL[key] && !['gemini', 'groq'].includes(key))) {
  console.log('모델 키: ' + [...Object.keys(LOCAL), 'gemini', 'groq'].join(' · '));
  process.exit(1);
}

// 거절 이유 (게임의 cleanOutput은 이유를 돌려주지 않으므로, 같은 함수들로 다시 확인)
// cleanOutput(src/ai/validate.ts)과 같은 순서로 확인한다
function whyRejected(raw: string, c: (typeof cases)[number]): string {
  let t = stripThinking(raw);
  t = t.replace(/^(대사|답변|출력|수정된 대사|다듬은 대사|다듬은 이야기|다듬은 소개|소개)\s*[:：]\s*/u, '');
  t = t.replace(/^[A-Za-z가-힣]{1,6}\s*[:：]\s*/u, (m) => (/[가-힣]/.test(m) && m.length <= 6 ? '' : m));
  t = t.replace(/^["“'「『]+|["”'」』]+$/gu, '').trim();
  t = t.replace(/\s*[\p{Extended_Pictographic}\u{FE0F}\u{200D}]+/gu, '').trim();
  t = t.split('\n')[0].trim();
  if (!t) return '빈 출력';
  if (/[一-鿿぀-ヿ]/.test(t)) return '한자·일본어';
  const hangul = (t.match(/[가-힣]/g) ?? []).length, latin = (t.match(/[A-Za-z]/g) ?? []).length;
  if (hangul < 4 || latin > hangul * 0.2) return '한국어 아님';
  if (/[a-z]/.test(t)) return '영어 조각';
  if (looksBroken(t)) return '글자 깨짐';
  const ratio = t.length / Math.max(1, c.draft.length);
  if (t.length > Math.max(c.draft.length * 5, 60) || (c.draft.length >= 12 && ratio < 0.3)) return '길이';
  for (const stem of ['사귀', '사귄', '연인', '고백', '데이트', '헤어', '짝사랑', '애인']) if (c.draft.includes(stem) && !t.includes(stem)) return '연애 표현 빠짐';
  if (c.register === 'polite' && !soundsPolite(t)) return '존댓말 어김';
  if (c.register === 'casual') {
    const ends = t.split(/(?<=[.!?…~])\s+/).map((x) => x.replace(/[\s.!?…~"”')]+$/u, '')).filter(Boolean);
    if (ends.length && ends.every((x) => /(요|니다|니까|세요|시오)$/.test(x))) return '반말 어김';
  }
  const fromDraft = [...c.draft.matchAll(/([가-힣]{2,4})\s?씨/g)].map((m) => m[1]);
  if (wrongNameAddressed(t, [...c.names, ...fromDraft], c.draft)) return '이름 틀림';
  return '너무 김';
}

async function runLocal(): Promise<{ label: string; meta: object; gen: (m: Msg[]) => Promise<string> }> {
  const T = await import('@huggingface/transformers');
  T.env.cacheDir = process.env.MODEL_CACHE ?? resolve(here, '..', '..', '..', 'model-cache');
  T.env.allowRemoteModels = false; // 받아 둔 모델만 (실수로 수 GB를 내려받지 않게)
  const m = LOCAL[key];
  const device = (deviceArg ?? 'cpu') as 'cpu' | 'dml';
  const pipe = await T.pipeline('text-generation', m.repo, { dtype: m.dtype as 'q4', device });
  return {
    label: m.label,
    meta: { runtime: 'transformers.js (Node, ONNX)', repo: m.repo, dtype: m.dtype, device },
    gen: async (msgs) => {
      const out = await pipe(msgs as never, { max_new_tokens: 60, do_sample: true, temperature: 0.4, top_k: 30, top_p: 0.85, repetition_penalty: 1.1, no_repeat_ngram_size: 4 } as never);
      const g = (out as { generated_text: string | Msg[] }[])[0].generated_text;
      return typeof g === 'string' ? g : g.at(-1)!.content;
    },
  };
}

function apiKey(name: string): string {
  if (process.env[name]) return process.env[name]!;
  const f = process.env.ASIWRITE_KEYS_FILE ?? join(homedir(), '.asiwrite-eval.env');
  if (existsSync(f)) {
    const line = readFileSync(f, 'utf8').split(/\r?\n/).find((l) => l.startsWith(name + '='));
    if (line) return line.slice(name.length + 1).trim();
  }
  console.log(`${name} 가 없어요 (환경 변수 또는 ${f})`);
  process.exit(1);
}

// 게임(ai/cloud.ts)과 같은 순서로 모델 고르기
const rankGemini = (names: string[]) => {
  const score = (n: string) => {
    const v = parseFloat(n.match(/gemini-(\d+(?:\.\d+)?)/)?.[1] ?? '0');
    return (/flash-lite/.test(n) ? 0 : /flash/.test(n) ? 1 : 3) * 100 - v * 10 + (/(preview|exp|thinking|tts|image|live|audio|embedding)/.test(n) ? 50 : 0);
  };
  return names.filter((n) => /gemini/.test(n) && !/(embedding|tts|image-generation|aqa)/.test(n)).sort((a, b) => score(a) - score(b));
};
const rankGroq = (names: string[]) => {
  const score = (n: string) =>
    /(whisper|guard|tts|playai|prompt-guard|compound|saba)/.test(n) ? 999 : /llama-4-scout/.test(n) ? 0 : /llama-4-maverick/.test(n) ? 1 : /llama-3.3-70b/.test(n) ? 2 : /kimi|qwen3/.test(n) ? 3 : /8b-instant/.test(n) ? 4 : /gpt-oss/.test(n) ? 8 : 6;
  return names.filter((n) => score(n) < 999).sort((a, b) => score(a) - score(b));
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function runApi(): Promise<{ label: string; meta: object; gen: (m: Msg[]) => Promise<string> }> {
  if (key === 'gemini') {
    const k = apiKey('GEMINI_API_KEY');
    const list = await (await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(k)}&pageSize=200`)).json();
    const names = (list.models ?? []).filter((m: { supportedGenerationMethods?: string[] }) => m.supportedGenerationMethods?.includes('generateContent')).map((m: { name: string }) => m.name.replace(/^models\//, ''));
    const model = rankGemini(names)[0];
    return {
      label: `Gemini (${model})`,
      meta: { runtime: 'Gemini API', model },
      gen: async (msgs) => {
        const sys = msgs.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
        const contents = msgs.filter((m) => m.role !== 'system').map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
        for (let attempt = 0; ; attempt++) {
          const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(k)}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ systemInstruction: { parts: [{ text: sys }] }, contents, generationConfig: { temperature: 0.4, maxOutputTokens: 120 } }),
          });
          if (res.status === 429 && attempt < 6) { await sleep(15000 * (attempt + 1)); continue; }
          if (!res.ok) throw new Error(`gemini ${res.status}`);
          const j = await res.json();
          await sleep(4500); // 무료 등급 분당 한도 안쪽으로
          return j?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? '').join('') ?? '';
        }
      },
    };
  }
  const k = apiKey('GROQ_API_KEY');
  const list = await (await fetch('https://api.groq.com/openai/v1/models', { headers: { Authorization: `Bearer ${k}` } })).json();
  const model = rankGroq((list.data ?? []).map((m: { id: string }) => m.id))[0];
  return {
    label: `Groq (${model})`,
    meta: { runtime: 'Groq API', model },
    gen: async (msgs) => {
      for (let attempt = 0; ; attempt++) {
        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${k}` },
          body: JSON.stringify({ model, messages: msgs, temperature: 0.4, max_tokens: 120 }),
        });
        if (res.status === 429 && attempt < 6) { await sleep(10000 * (attempt + 1)); continue; }
        if (!res.ok) throw new Error(`groq ${res.status}`);
        const j = await res.json();
        await sleep(2500);
        return j?.choices?.[0]?.message?.content ?? '';
      }
    },
  };
}

const runner = LOCAL[key] ? await runLocal() : await runApi();
const isApi = !LOCAL[key];
const outDir = join(here, 'data', 'out');
mkdirSync(outDir, { recursive: true });
const results: object[] = [];
let pass = 0, totalMs = 0;
const t0 = Date.now();
for (const [i, c] of cases.entries()) {
  const t1 = Date.now();
  let raw = '';
  try {
    raw = await runner.gen(isApi ? c.api : c.local);
  } catch (e) {
    raw = `[오류] ${(e as Error).message}`;
  }
  const ms = Date.now() - t1 - (isApi ? (key === 'gemini' ? 4500 : 2500) : 0);
  totalMs += ms;
  const text = stripThinking(raw).trim();
  const clean = cleanOutput(raw, 'line', c.draft, c.register, c.names);
  if (clean) pass++;
  results.push({ id: c.id, raw, text, clean, rejected: clean ? null : whyRejected(raw, c), ms });
  console.log(`${String(i + 1).padStart(2)}/${cases.length} ${clean ? '통과' : '거절'} ${(ms / 1000).toFixed(1)}s  ${text.replace(/\n/g, ' ⏎ ').slice(0, 70)}`);
}
writeFileSync(join(outDir, `${key}.json`), JSON.stringify({ key, label: runner.label, ...runner.meta, date: new Date().toISOString(), results }, null, 1));
console.log(`${runner.label}: 통과 ${pass}/${cases.length} · 문장당 평균 ${(totalMs / cases.length / 1000).toFixed(1)}s · 전체 ${((Date.now() - t0) / 60000).toFixed(1)}분`);
