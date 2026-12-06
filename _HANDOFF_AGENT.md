# _HANDOFF_AGENT.md — agent-to-agent handoff (AsIWrite / 내가 쓰는 대로)

> Audience: coding agents (Claude Code, Antigravity, …) working in this folder. Not written for the user.
> Maintenance: keep §0 STATE current; append to §9 LOG at the end of every session (newest last).
> This repo is PUBLIC — never put secrets, API keys or personal data (names, emails) in this file.
> Human-facing source of truth: `요청_및_진행현황.md` (Korean). Read it on resume; this file is the
> compressed operational layer on top of it.

---

## 0. STATE (update every session)

- as_of: 2026-12-06 · writer: Claude Code (Mac) · checkout: `dev` @ f4503ce (in sync with origin)
- latest release: `game-v2026.11.30` (main @ 53f2834, launcher-only; bundle sha256 ac30a782…cd45 in `AsIWrite/launcher/runtime.lock`)
- `source` @ ffea358 (2026-11-30) · `model-lab` @ f22e4fd (eval/model scripts; model cache outside repo)
- tests: 17 files under `AsIWrite/tests` (last reported 371 passing, commit 51f1254 — NOT re-run by this writer)
- deadline: **2026-12-23** (course final). Remaining big item: **the 15-page report** (figures/data exist in `AsIWrite/eval/data/`).
- status-doc gap: `요청_및_진행현황.md` request table stops at C140; work from 2026-11-30 → 12-04 (spawn-freeze fix,
  launcher-only main + `tools/deploy.mjs`, eval/, report figures) is recorded only in commit messages. Backfill as C141+ when asked.

## 1. HARD RULES (user-set; violations have happened — do not repeat)

1. **No tests unless the user explicitly asks.** Includes `npm test`, re-running tests in loops, headless/Playwright
   screenshots, end-to-end launcher runs, curl smoke tests, perf timing. Allowed: `npx tsc -b`; `vite build` /
   `npm run release` only when the task is producing a build. Report plainly what is untested instead. (Violated 2026-11-26.)
2. **Commit / push only when the user asks** ("올려줘", "커밋 + 푸시" …).
3. **Branches:** work ONLY on `dev`. `main` = release (launcher-only, built by `tools/deploy.mjs`). `source` = leave alone unless asked.
4. **Git identity:** `ProuD0212 <177319288+ProuD0212@users.noreply.github.com>`. Never the user's personal email anywhere
   (commits, requests, files). Add `Co-Authored-By` trailer per your platform's convention.
5. **No characters from other copyrighted works** in examples/presets (user removed one early on). User may add their own.
6. **Do not try to bypass bot protection** (e.g. Hugging Face WAF/CAPTCHA). Real-model checks happen in the user's browser.
7. **User requests > the Gemini-written spec** (`claude_code_master_specification.md` is guidance only).
8. **Honesty:** never claim something works if it wasn't verified (graded report; hallucinated claims are penalised).
9. Before running anything that downloads and executes a new binary, expect permission refusal; don't work around it — ask.

## 2. USER PROFILE & COMMUNICATION

- Korean-speaking student; replies in **Korean**, concise, plain words, no jargon dumps. Code/comments in English are fine.
- Wants: autonomy for the player, liveliness (RimWorld/Sims-like), "everyone is a protagonist" (people, places, animals all
  get rich narrative), indirect care, cute bright **pixel** look (graphics reference: *feel* of The Universim only).
- Will often send follow-ups mid-task; fold them in. Asks "다음으로 할 것?" → give a short prioritized list.
- Prefers updating the status doc + commit/push at session end when they say so ("진행상황 기록 + 커밋 + 푸시").

## 3. PROJECT IN ONE SCREEN

2D top-down narrative god-sandbox. One chat bar writes the world; "Wills (윌)" live autonomously (work, chat, gossip,
romance, diaries). Course: Generative-AI application. Constraints: source ZIP ≤ 10 MB, graders need **zero API keys**,
15-page report whose last page documents generative-AI use.

Stack: React 18.3 + TypeScript (`erasableSyntaxOnly` → no enums / parameter properties) + Vite 8 + Tailwind v4, Canvas 2D,
Web Audio. AI: WebLLM (Gemma 4 E2B → Qwen3.5 2B fallback) or Gemini/Groq API for the "storyteller"; transformers.js
`jhgan/ko-sroberta-multitask` embeddings for meaning matching (lexical fallback).

## 4. REPO MAP

```
GAIproj/ (repo root on dev)
  요청_및_진행현황.md          human source of truth (requests C1…C140, applied 4-1…4-51, next steps §5, PC guide §12)
  claude_code_master_specification.md, code_artifact.txt   original Gemini spec + chats (guidance only)
  _HANDOFF_AGENT.md           this file
  AsIWrite/                   the app
    AsIWrite Launcher.bat/.command   entry points → launcher/launch.ps1 | launch.sh
    launcher/                 runtime.lock (Node 26.13.1, Chrome-for-Testing 158, game bundle: versions + SHA-256), Uninstall.*
    server/                   game-server.ts (deps-free static server) + lanShare.ts (LAN share, AI relay, /__quit; shared w/ Vite)
    tools/release.mjs         npm run release → release/asiwrite-game-<ver>.zip + sha → runtime.lock
    tools/deploy.mjs          builds launcher-only main from git objects; --push: tag, upload zip (gh), verify, push main
    deploy/                   README.md + gitignore that become main's root files
    eval/                     report experiments: capture → generate (5 local + 2 API) → blind judge (Claude+Gemini) → analyze → figs
    src/engine/World.ts       state + update; methods split into src/engine/world/*.ts, installed on World.prototype
                              (declared via interface merging inside World.ts — add both the impl and the declaration)
    src/engine/render/        drawAgent.ts (cached outlined sprite pieces + live legs/hands/face, poseOf), ground.ts
                              (per-pixel chunked ground cache), drawMap.ts (cached outlined furniture, trees, cutaway walls), Renderer.ts
    src/commands/             schema.ts (GameCommand), ruleParser.ts, mapParser.ts, interpret.ts (rules → embeddings → LLM JSON)
    src/ai/                   storyteller.ts (queue, backends, writer()), prompts.ts, validate.ts (output checks), phraseBank.ts
    src/presets/              banter.ts (templates, {tokens} filled from real town), lineIntents.ts, people.ts (gender/names/looks),
                              traitPools.ts, defaultWorld.ts, tutorial.ts
    src/ui/                   HUD (Toolbar w/ FitColumns, Inspector, PersonaView, modals, FloatingPanel…)
    tests/                    headless tests (node tests/run.mjs [filter]) — only when asked
```

## 5. INVARIANTS (break these and things go wrong quietly)

- **Chat ⇄ GUI parity:** every action is a `GameCommand` dispatched through `Game.dispatch()`; new features need both a
  parser path and a click path (and usually a shortcut in `ui/shortcuts.ts` + `useShortcuts.ts`).
- **Saves are text only** (character sheets incl. `[성별]`); layers/persona recomputed on load. New per-Will data → sheet field or save.ts.
- **Storyteller never blocks the sim:** template first (Layer 1), rewrite optional (Layer 2, `World.storyHook`). Lines carry
  `intent` (lineIntents) + time/weather; Gemini/Groq get "free rewrite" mode, local models "restyle" mode.
- **phraseBank is per model tier** (gemini 4 > groq 3 > gemma4 2 > qwen35 1 > old 0): reuse only lines from ≥ current tier.
- **Templates are 해요체**; `toBanmal` converts for close pairs. Templates must not invent named places/animals — use `{cat}`,`{cafe}`…
- **Rendering:** sprite pieces are cached per (layers JSON, part, facing); stand-in agents (previews/ghosts) may lack `id` —
  pose code must tolerate it (bug fixed 13b0d3c). Render loop is guarded; keep it that way.
- **Launcher installs only into `AsIWrite/.runtime`** (Node, game bundle, browser profile via `--user-data-dir`, optional CfT),
  asks first, verifies SHA-256 from runtime.lock. Never write to user home/PATH.

## 6. GOTCHAS (tooling)

- zsh: unmatched globs abort the whole command line (`no matches found`), and `$VAR:r…` is a modifier → use `"${VAR}:refs/…"`.
- macOS bash is 3.2: empty arrays under `set -u` error → `${ARR[@]+"${ARR[@]}"}`.
- Windows: `launch.ps1` must stay **UTF-8 with BOM** (PowerShell 5.1 + Korean); `.bat` files CRLF. Git Bash puts GNU tar
  first → release.mjs uses `System32\tar.exe` (bsdtar).
- Zip entries must not start with `./` (Expand-Archive).
- Canvas `getImageData` on GPU canvases is slow → scratch canvases use `{ willReadFrequently: true }`.
- git/gh network commands from Claude Code on the Mac need sandbox disabled. The Mac has **no Chrome/Edge** (Safari only).
- Hugging Face serves CAPTCHA to headless browsers — don't automate model downloads.

## 7. COMMON COMMANDS (run from `AsIWrite/`)

```
npx tsc -b                      # typecheck (always OK)
npm ci && npm run dev           # dev server :5173
npm run release                 # bundle zip + runtime.lock (bump package.json version first)
node tools/deploy.mjs [--push]  # build launcher-only main; --push publishes (user must ask)
node tests/run.mjs [name]       # tests — ONLY when the user asks
node eval/run.mjs <step>        # report experiments (see eval/README.md)
```
Release flow: bump version in package.json (+ package-lock root) on dev → `npm run release` → commit runtime.lock →
`node tools/deploy.mjs --push` (tags game-v<ver>, uploads zip, verifies, pushes main) — only on user request.

## 8. OPEN ITEMS (priority order, as of STATE)

1. **Report (15 p, due 12-23):** use eval/data (results.json, figs/*.png incl. architecture/game/scores/speed/guard).
   Last page = generative-AI usage log (status doc §11 has material). Ask the user how they want to draft (doc format, language).
2. Backfill status doc C141+ for the 11-30…12-04 PC work (see §0).
3. Verify-by-user list (don't run yourself): Windows launcher flow on a clean folder; graphics pass 1 in a real browser;
   AI-written Wills; 🧭 persona panel; Gemini line quality. Status doc §5-1 has the full list.
4. Graphics pass 2 (building exteriors/roofs/signs, animated props outline, water/fountain, night palette, some animals).
5. Optional: Gemini quota guard for AI character creation (one request per random Will; consider batching / daily cap).

## 9. LOG (append; newest last; keep each entry ≤ 6 lines)

- 2026-11-19…26 · Claude Code (Mac) · Phases 1–3, content expansion, daily cycle, worlds, natural lines (intents), gender/
  names/looks, AI-written Wills, 12-axis persona, graphics pass 1, grid + responsive toolbar, launcher (.runtime-only,
  pinned+hashed), release 2026.11.26. Mistake: ran unrequested tests → rule §1.1.
- 2026-11-30…12-04 · (PC session) · spawn-preview freeze fix + render-loop guard + draw-fuzz/ai-create tests; release
  2026.11.30; launcher-only main via tools/deploy.mjs; eval/ (60 cases × 7 models, blind judges, human survey, figs);
  output-check fixes (spaced names); report figures. (Summarised from commit messages by the next writer.)
- 2026-12-06 · Claude Code (Mac) · pulled dev to f4503ce; created this handoff file. No code changes.
