// 보고서용 그림 만들기: data/results.json → SVG → PNG (Edge 헤드리스로 2배 해상도 캡처)
//   node eval/charts.mjs [출력 폴더]      (기본: eval/data/figs)
// 인쇄용이라 밝은 배경 한 가지. 색: 계열 1 파랑 #257de0, 계열 2 주황 #f47230 (검증된 기본 팔레트의 앞 두 칸).
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const R = JSON.parse(readFileSync(join(here, 'data', 'results.json'), 'utf8'));
const out = resolve(process.argv[2] ?? join(here, 'data', 'figs'));
mkdirSync(out, { recursive: true });

const C = { ink: '#191919', muted: '#666666', grid: '#e3e3e3', axis: '#9a9a9a', s1: '#257de0', s2: '#f47230', band: '#f3f5f8', ref: '#8a8a8a' };
const FONT = "'Malgun Gothic','맑은 고딕','Apple SD Gothic Neo',sans-serif";
const NAME = {
  template: '템플릿 (AI 없음)', gemini: 'Gemini 3.5 Flash-Lite', groq: 'Qwen3.8 27B (Groq)', gemma4: 'Gemma 4 E2B',
  exaone: 'EXAONE 3.5 2.4B', qwen35: 'Qwen3.5 2B', gemma3: 'Gemma 3 1B', qwen25: 'Qwen2.5 0.5B',
};
const API = new Set(['gemini', 'groq']);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const f2 = (x) => x.toFixed(2);
const J = (j, c) => R.judged[j][c];
const both = (c, k = 'overall') => (J('claude', c)[k].mean + J('gemini', c)[k].mean) / 2;
const conds = R.conditions.map((c) => c.key);
const text = (x, y, s, o = {}) =>
  `<text x="${x}" y="${y}" font-size="${o.size ?? 22}" fill="${o.fill ?? C.ink}" text-anchor="${o.anchor ?? 'start'}"${o.weight ? ` font-weight="${o.weight}"` : ''}>${esc(s)}</text>`;
const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="${FONT}"><rect width="${w}" height="${h}" fill="#ffffff"/>${body}</svg>`;

// ── 그림 A: 모델별 종합 점수 (두 평가자, 95% 신뢰구간) ──
function figScores() {
  const rows = [...conds].sort((a, b) => both(b) - both(a));
  const W = 1000, top = 70, rh = 58, H = top + rows.length * rh + 70, x0 = 300, x1 = 960;
  const X = (v) => x0 + ((v - 1) / 4) * (x1 - x0);
  let b = '';
  // 범례
  b += `<circle cx="${x0 + 8}" cy="30" r="8" fill="${C.s1}"/>${text(x0 + 24, 38, 'Claude 평가')}`;
  b += `<rect x="${x0 + 170}" y="22" width="16" height="16" fill="${C.s2}" rx="2"/>${text(x0 + 194, 38, 'Gemini 평가')}`;
  b += text(x0 + 340, 38, '선: 95% 신뢰구간', { fill: C.muted, size: 20 });
  // 격자·축
  for (let v = 1; v <= 5; v++) {
    b += `<line x1="${X(v)}" y1="${top - 6}" x2="${X(v)}" y2="${top + rows.length * rh}" stroke="${C.grid}" stroke-width="1.5"/>`;
    b += text(X(v), top + rows.length * rh + 30, v, { anchor: 'middle', fill: C.muted });
  }
  b += text((x0 + x1) / 2, top + rows.length * rh + 62, '종합 점수 (문맥·문법·자연스러움·인물성 평균, 1~5)', { anchor: 'middle', fill: C.muted, size: 20 });
  // 템플릿 기준선 (두 평가자 평균)
  const tpl = both('template');
  b += `<line x1="${X(tpl)}" y1="${top - 6}" x2="${X(tpl)}" y2="${top + rows.length * rh}" stroke="${C.ref}" stroke-width="2" stroke-dasharray="6 6"/>`;
  rows.forEach((c, i) => {
    const y = top + i * rh + rh / 2;
    if (c === 'template') b += `<rect x="10" y="${y - rh / 2 + 3}" width="${W - 20}" height="${rh - 6}" fill="${C.band}" rx="6"/>`;
    b += text(x0 - 16, y + 8, NAME[c], { anchor: 'end', weight: c === 'template' ? 700 : 400 });
    const draw = (j, dy, color, shape) => {
      const o = J(j, c).overall;
      b += `<line x1="${X(o.ci[0])}" y1="${y + dy}" x2="${X(o.ci[1])}" y2="${y + dy}" stroke="${color}" stroke-width="2.5" stroke-linecap="round"/>`;
      b += shape === 'c'
        ? `<circle cx="${X(o.mean)}" cy="${y + dy}" r="8" fill="${color}" stroke="#fff" stroke-width="2"/>`
        : `<rect x="${X(o.mean) - 8}" y="${y + dy - 8}" width="16" height="16" rx="2" fill="${color}" stroke="#fff" stroke-width="2"/>`;
    };
    draw('claude', -9, C.s1, 'c');
    draw('gemini', 9, C.s2, 's');
  });
  b += text(X(tpl) + 8, top - 12, `AI 없음 ${f2(tpl)}`, { size: 19, fill: C.muted });
  return svg(W, H, b);
}

// ── 그림 B: 출력 검사의 효과 (모델 원문 → 실제 화면) ──
function figGuard() {
  const rows = conds.filter((c) => c !== 'template').sort((a, b) => both(b) - both(a));
  const W = 1000, top = 110, rh = 54, H = top + rows.length * rh + 70, x0 = 300, x1 = 840;
  const X = (v) => x0 + ((v - 1) / 4) * (x1 - x0);
  let b = '';
  b += `<circle cx="${x0 + 8}" cy="30" r="8" fill="#fff" stroke="${C.s1}" stroke-width="3"/>${text(x0 + 24, 38, '모델 원문')}`;
  b += `<circle cx="${x0 + 150}" cy="30" r="8" fill="${C.s1}"/>${text(x0 + 166, 38, '실제 화면 (거절된 문장은 템플릿으로)')}`;
  b += text(x1 + 30, top - 12, '검사 통과', { weight: 700, size: 20 });
  for (let v = 1; v <= 5; v++) {
    b += `<line x1="${X(v)}" y1="${top - 6}" x2="${X(v)}" y2="${top + rows.length * rh}" stroke="${C.grid}" stroke-width="1.5"/>`;
    b += text(X(v), top + rows.length * rh + 30, v, { anchor: 'middle', fill: C.muted });
  }
  b += text((x0 + x1) / 2, top + rows.length * rh + 62, '종합 점수 (두 평가자 평균, 1~5)', { anchor: 'middle', fill: C.muted, size: 20 });
  const tpl = both('template');
  b += `<line x1="${X(tpl)}" y1="${top - 6}" x2="${X(tpl)}" y2="${top + rows.length * rh}" stroke="${C.ref}" stroke-width="2" stroke-dasharray="6 6"/>`;
  b += text(X(tpl) + 8, top - 12, `AI 없음 ${f2(tpl)}`, { size: 19, fill: C.muted });
  rows.forEach((c, i) => {
    const y = top + i * rh + rh / 2;
    const raw = both(c), scr = both(c, 'onScreen');
    b += text(x0 - 16, y + 8, NAME[c], { anchor: 'end' });
    b += `<line x1="${X(raw)}" y1="${y}" x2="${X(scr)}" y2="${y}" stroke="${C.axis}" stroke-width="2.5"/>`;
    b += `<circle cx="${X(raw)}" cy="${y}" r="8" fill="#fff" stroke="${C.s1}" stroke-width="3"/>`;
    b += `<circle cx="${X(scr)}" cy="${y}" r="8" fill="${C.s1}" stroke="#fff" stroke-width="2"/>`;
    b += text(x1 + 30, y + 8, `${Math.round(R.auto[c].passRate * 60)}/60`, { size: 21 });
  });
  return svg(W, H, b);
}

// ── 그림 C: 품질과 속도 ──
function figSpeed() {
  const W = 1000, H = 560, x0 = 110, x1 = 960, y0 = 470, y1 = 40;
  const X = (s) => x0 + (s / 14) * (x1 - x0), Y = (v) => y0 - ((v - 1) / 4) * (y0 - y1);
  let b = '';
  for (let v = 1; v <= 5; v++) {
    b += `<line x1="${x0}" y1="${Y(v)}" x2="${x1}" y2="${Y(v)}" stroke="${C.grid}" stroke-width="1.5"/>`;
    b += text(x0 - 14, Y(v) + 8, v, { anchor: 'end', fill: C.muted });
  }
  for (let s = 0; s <= 14; s += 2) b += text(X(s), y0 + 32, s, { anchor: 'middle', fill: C.muted });
  b += `<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y0}" stroke="${C.axis}" stroke-width="1.5"/>`;
  b += text((x0 + x1) / 2, y0 + 66, '문장 하나에 걸린 시간 (초) — 내장 모델은 CPU, API는 응답 시간', { anchor: 'middle', fill: C.muted, size: 20 });
  b += `<text transform="translate(34 ${(y0 + y1) / 2}) rotate(-90)" font-size="20" fill="${C.muted}" text-anchor="middle">종합 점수 (두 평가자 평균)</text>`;
  // 범례
  b += `<circle cx="${x1 - 330}" cy="${y1 + 4}" r="9" fill="${C.s1}"/>${text(x1 - 314, y1 + 12, '내장 모델')}`;
  b += `<rect x="${x1 - 190}" y="${y1 - 5}" width="18" height="18" rx="2" fill="${C.s2}"/>${text(x1 - 164, y1 + 12, 'API 모델')}`;
  const tpl = both('template');
  b += `<line x1="${x0}" y1="${Y(tpl)}" x2="${x1}" y2="${Y(tpl)}" stroke="${C.ref}" stroke-width="2" stroke-dasharray="6 6"/>`;
  b += text(x0 + 10, Y(tpl) - 10, `AI 없음 (템플릿) ${f2(tpl)}`, { size: 19, fill: C.muted });
  const off = { gemini: [16, 8, 'start'], groq: [16, -14, 'start'], gemma4: [0, 40, 'middle'], exaone: [-16, 8, 'end'], qwen35: [16, 8, 'start'], gemma3: [16, 8, 'start'], qwen25: [16, 8, 'start'] };
  for (const c of conds.filter((c) => c !== 'template')) {
    const x = X(R.auto[c].msPerLine / 1000), y = Y(both(c));
    b += API.has(c)
      ? `<rect x="${x - 9}" y="${y - 9}" width="18" height="18" rx="2" fill="${C.s2}" stroke="#fff" stroke-width="2"/>`
      : `<circle cx="${x}" cy="${y}" r="9" fill="${C.s1}" stroke="#fff" stroke-width="2"/>`;
    const [dx, dy, a] = off[c];
    b += text(x + dx, y + dy, NAME[c], { anchor: a, size: 20 });
  }
  return svg(W, H, b);
}

// ── 그림 D: 시스템 구조 ──
function figArch() {
  const W = 1000, H = 640;
  const box = (x, y, w, h, title, lines = [], o = {}) => {
    let s = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${o.fill ?? '#ffffff'}" stroke="${o.stroke ?? C.axis}" stroke-width="${o.sw ?? 1.6}"/>`;
    s += text(x + w / 2, y + 30, title, { anchor: 'middle', weight: 700, size: 20 });
    lines.forEach((l, i) => (s += text(x + w / 2, y + 56 + i * 22, l, { anchor: 'middle', size: 17, fill: C.muted })));
    return s;
  };
  const arrow = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${C.ref}" stroke-width="2" marker-end="url(#ar)"/>`;
  let b = `<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${C.ref}"/></marker></defs>`;
  // 위: 조작의 흐름
  b += text(20, 30, '게임 조작의 흐름', { weight: 700, size: 19, fill: C.muted });
  b += box(20, 46, 150, 92, '플레이어', ['채팅 한 줄', '또는 버튼·클릭']);
  b += box(200, 46, 270, 136, '명령 해석', ['① 규칙', '② 의미 모델로 뜻이 가까운 명령', '③ 이야기꾼이 명령으로 번역', '   (형식·근거 검사 후 실행)'], { stroke: C.s1, sw: 2.4 });
  b += box(500, 46, 230, 110, '시뮬레이션 엔진', ['윌의 행동·일과·대화', '관계·소문·사건'], {});
  b += box(760, 46, 220, 110, '화면 그리기', ['Canvas 2D', '이미지 파일 없음']);
  b += arrow(170, 92, 198, 92) + arrow(470, 100, 498, 100) + arrow(730, 100, 758, 100);
  // 가운데: AI 계층
  b += `<rect x="20" y="214" width="960" height="180" rx="12" fill="${C.band}" stroke="none"/>`;
  b += text(36, 380, 'AI 계층 — 게임과 따로 돌아가는 작업 공간(Web Worker)', { weight: 700, size: 19, fill: C.muted });
  b += box(40, 236, 360, 92, '의미 모델 (임베딩)', ['ko-sroberta-multitask · 문장 → 벡터', '없으면: 글자 비교'], { stroke: C.s1, sw: 2.4 });
  b += box(430, 236, 530, 92, '이야기꾼 (생성형 AI)', ['API: Gemini · Groq   |   내장: Gemma 4 E2B → Qwen3.5 2B', '없으면: 템플릿 문장 그대로'], { stroke: C.s2, sw: 2.4 });
  b += arrow(300, 182, 260, 234) + arrow(400, 182, 560, 234) + arrow(615, 156, 690, 234);
  b += text(286, 214, '②', { size: 18, fill: C.muted }) + text(496, 204, '③', { size: 18, fill: C.muted }) + text(664, 200, '대사·소개글·새 윌', { size: 17, fill: C.muted });
  // 아래: 대사 한 줄의 흐름
  b += text(20, 438, '대사 한 줄이 나오는 과정 — 결과가 정해진 뒤 한 번만 말한다', { weight: 700, size: 19, fill: C.muted });
  const y = 454;
  b += box(20, y, 200, 100, '① 말풍선에 「…」', ['대사를 준비하는 중', '(대화는 기다림)']);
  b += box(250, y, 210, 100, '② 이야기꾼이', ['성격·관계·의도에', '맞게 다시 씀'], { stroke: C.s2, sw: 2.4 });
  b += box(490, y, 210, 100, '③ 출력 검사', ['말투·이름·글자 깨짐', '길이·영어 조각']);
  b += box(730, y, 250, 46, '통과 → 다듬은 대사 (✨)', [], { stroke: C.s1, sw: 2.4 });
  b += box(730, y + 54, 250, 46, '거절 → 템플릿 대사', []);
  b += arrow(220, y + 50, 248, y + 50) + arrow(460, y + 50, 488, y + 50) + arrow(700, y + 40, 728, y + 23) + arrow(700, y + 60, 728, y + 77);
  b += text(500, 618, '모든 AI 기능에 "없거나 틀렸을 때"의 길이 있어, 키·GPU가 없는 컴퓨터에서도 게임은 그대로 동작한다.', { anchor: 'middle', size: 17, fill: C.muted });
  return svg(W, H, b);
}

const figs = { 'scores': figScores(), 'guard': figGuard(), 'speed': figSpeed(), 'architecture': figArch() };
const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const prof = mkdtempSync(join(tmpdir(), 'asiwrite-fig-'));
try {
  for (const [name, s] of Object.entries(figs)) {
    const w = +s.match(/width="(\d+)"/)[1], h = +s.match(/height="(\d+)"/)[1];
    writeFileSync(join(out, `${name}.svg`), s);
    const html = join(out, `${name}.html`);
    writeFileSync(html, `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#fff}</style>${s}`);
    execFileSync(edge, ['--headless=new', '--disable-gpu', '--mute-audio', `--user-data-dir=${prof}`, '--hide-scrollbars', '--force-device-scale-factor=2', `--window-size=${w},${h}`, `--screenshot=${join(out, `${name}.png`)}`, pathToFileURL(html).href], { stdio: 'ignore', timeout: 60000 });
    rmSync(html);
    console.log(`${name}.png (${w}×${h})`);
  }
} finally {
  rmSync(prof, { recursive: true, force: true });
}
