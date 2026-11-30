# eval — 생성형 AI 평가 실험

보고서 4~5장의 실험 코드와 원자료입니다. 이야기꾼(생성형 AI)이 대사를 다시 쓸 때 AI가 없을 때(템플릿)보다 나아지는지, 어떤 모델이 나은지를 실제 게임 문맥으로 측정합니다.

모든 스크립트는 앱 폴더(`AsIWrite/`)에서 `npm ci` 뒤에 실행합니다. `.ts`는 `node eval/run.mjs <이름>`으로 게임 코드와 함께 빌드해 실행합니다.

| 단계 | 명령 | 하는 일 | 결과 |
|---|---|---|---|
| 1 | `node eval/run.mjs capture` | 실제 게임 세계 3개를 4일씩 돌려 이야기꾼에게 가는 대사 요청을 문맥 그대로 모으고 60개를 고름 | `data/cases.json`, `data/day-lines.json` |
| 2 | `node eval/run.mjs generate <모델> [cpu]` | 같은 60개를 각 모델이 다시 씀 (`gemma4` `qwen35` `gemma3` `exaone` `qwen25` · `gemini` `groq`) | `data/out/<모델>.json` |
| 3 | `node eval/judge-pack.mjs` | 템플릿 + 모델 문장을 문맥마다 섞어 블라인드 채점 묶음을 만듦 (정답 표는 따로) | `data/judge/items.json`, `key.json`, `claude/`, `gemini-prompts/` |
| 3 | (사람) | Claude가 `claude/batch-*.md`를, Gemini 웹이 `gemini-prompts/batch-*.txt`를 같은 기준표(`rubric.md`)로 채점 | `data/judge/claude.json`, `gemini-answers/` |
| 3 | `node eval/gemini-import.mjs "<모델 이름>"` | Gemini 답을 모아 검사 | `data/judge/gemini.json` |
| 3 | `node eval/human-page.mjs` | 사람 채점 페이지(16문장) | `data/judge/human-page.html` → `human.json` |
| 4 | `node eval/run.mjs analyze` | 자동 지표, 평가자 점수·신뢰구간, 평가자끼리·사람과의 일치도 | `data/results.json` |
| 4 | `node eval/charts.mjs` | 보고서 그림 | `data/figs/*.png` |
| — | `node eval/run.mjs recheck` | 저장된 출력을 지금의 출력 검사로 다시 검사 (실험 후 검사기를 고친 효과) | 화면 출력 |

- 내장 모델은 저장소 밖 `../../model-cache`(또는 `MODEL_CACHE`)에 받아 둔 ONNX 파일을 씁니다. 받아 두지 않은 모델은 내려받지 않습니다.
- API 키는 환경 변수 `GEMINI_API_KEY` · `GROQ_API_KEY` 또는 `%USERPROFILE%\.asiwrite-eval.env`에서 읽고, 출력하지 않습니다.
- `data/out`의 `clean`·`rejected`는 실험 당시의 출력 검사 결과입니다. 그 뒤 고친 검사의 결과는 `recheck`로 봅니다.
