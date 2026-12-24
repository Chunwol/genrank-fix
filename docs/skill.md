# genrank-fix

**AI가 받는 질문에 우리 사이트가 답할 수 있는지 배포할 때마다 시험을 봅니다.**

[GenRank.com](https://www.genrank.com/)은 매주 AI 6곳에 같은 질문을 합니다. genrank-fix는 그 질문을 시험 문제로, 내 사이트의 문장을 답으로 삼아 채점합니다. 개편하다가 답이 이미지로 바뀌거나 AI 검색의 크롤러가 막히면 PR에서 실패합니다. 답을 고치는 일은 에이전트 스킬이 합니다.

**[설치 없이 체험하기](https://chunwol.github.io/genrank-fix/demo/)** | [시연 영상 1분 35초](https://github.com/Chunwol/genrank-fix/releases/download/v0.4.0/genrank-fix-demo.mp4)

업종을 고르고 "내 사이트로 시험 보기"에 첫 화면 소스를 붙여 넣으면 내 사이트도 바로 채점합니다. 업종 11개의 실제 질문이 들어 있고, 붙여 넣은 코드는 브라우저 밖으로 나가지 않습니다.

![체험 페이지 화면](../demo/preview.png)

## 이런 식입니다

펜션 사이트에서 글을 배너 이미지로 바꾸는 PR을 올렸을 때:

```text
점수 0 / 2

1. 애견 동반 숙소 추천해 줘
   X  "강아지와 함께 묵을 수 있고, 10kg 이하 두 마리까지 받습니다."
...
실패
- 1번 답이 사이트에서 사라졌습니다
```

채점은 문장이 크롤러가 읽는 HTML에 남아 있는지만 봅니다. AI를 부르지 않으므로 비용이 없고, 같은 코드에는 언제나 같은 점수가 나옵니다. 문장이 질문의 답이 되는지는 시험지를 만들 때 에이전트와 사람이 정합니다.

## PR마다 채점하기

에이전트에게 "genrank-fix로 시험지 만들어줘"라고 하면 `genrank.exam.json`이 생깁니다. 저장소에 넣고 빌드 다음에 추가합니다. API 키는 필요 없습니다.

```yaml
- uses: Chunwol/genrank-fix@v0.4.0
  with:
    site: dist        # 빌드된 HTML 폴더 또는 http://localhost:3000
```

동작하는 예시는 [examples/pension](../examples/pension)과 이 저장소의 [test.yml](../.github/workflows/test.yml)에 있습니다.

## 하는 일

1. **AI의 답을 읽습니다.** GenRank.com API로 질문별 AI 언급 횟수, 카테고리 순위, 인용된 출처를 가져옵니다.
2. **내 사이트와 잇습니다.** 사람들이 AI에게 하는 질문의 말이 내 사이트에 있는지, 언급이 적은 AI의 검색 크롤러가 막혀 있지 않은지 나란히 보여 줍니다.
3. **소스를 고칩니다.** 크롤러 차단, noindex, 빈 본문, 제목, 구조화 데이터, 사이트맵을 고칩니다. 모르는 사실은 지어내지 않고 물어봅니다.
4. **시험지로 남깁니다.** 고친 답이 다음 배포에서 사라지면 알려 줍니다.

학습용 크롤러(GPTBot, ClaudeBot, Google-Extended) 차단은 운영자의 선택으로 보고 바꾸지 않습니다.

## 시작하기

**1. 설치.** Claude Code에 차례로 입력합니다.

```text
/plugin marketplace add Chunwol/genrank-fix
/plugin install genrank-fix@genrank-fix
```

Codex, Cursor 등 다른 에이전트는 `npx skills add Chunwol/genrank-fix`로 설치합니다. Node.js 20.11 이상이 필요하고, 다른 패키지는 설치하지 않습니다.

**2. 키 연결.** [무료 키](https://www.genrank.com/api-key)를 받고 에이전트에게 말하면 입력할 명령을 알려 줍니다. 키는 채팅이 아니라 내 터미널에 입력하고, 화면에 보이지 않습니다. 건너뛰어도 사이트 점검과 수정은 됩니다.

```text
genrank-fix 키 연결해줘
```

**3. 사용.** 사이트 프로젝트에서 말합니다.

```text
genrank-fix로 우리 사이트 고쳐줘. 이름은 예시펜션이야.
genrank-fix로 점검하고 고치는 법만 알려줘. 이름은 예시펜션이야.
```

## 직접 고치는 법

[체험 페이지](https://chunwol.github.io/genrank-fix/demo/)의 항목마다 넣을 코드가 있고, 프레임워크별 위치는 [fixes.md](../skills/genrank-fix/references/fixes.md)에 있습니다.

## 스크립트만 쓰기

`skills/genrank-fix/scripts` 폴더에서 실행합니다.

```bash
node connect.mjs                                        # 키 연결 (--status 확인, --remove 삭제)
node check.mjs ./my-site --brand "예시펜션"              # 한 번에 확인
node check.mjs http://localhost:3000 --brand "예시펜션" --page /about
node exam.mjs new ./my-site --category "펜션"             # 시험지 만들기 (--region 지역)
node exam.mjs grade ./my-site                           # 채점
node audit.mjs ./my-site                                # 사이트만 점검
node genrank.mjs report "브랜드명"                       # AI 답변만 조회
node genrank.mjs category "치과"                         # 업종의 질문과 출처
```

## GenRank.com API를 쓰는 곳

| 하는 일 | API |
|---|---|
| 업종의 질문을 시험 문제로 받기 | `/categories`, `/categories/{key}/questions` |
| 질문마다 지금 AI가 답하는 이름과 횟수 | `/questions/{slug}/results` |
| 내 브랜드의 언급 횟수와 순위 | `/entities/search`, `/entities/{id}/overview`, `/models` |
| AI가 인용하는 사이트 | `/categories/{key}/citations` |

체험 페이지는 키를 노출하지 않으려고 이 API로 미리 받아 둔 문제([exams.json](../demo/exams.json))를 씁니다. 스킬과 명령줄 도구는 내 키로 바로 조회합니다.

## 확인한 것

- 자동 테스트 44개를 Windows와 Ubuntu, Node.js 20과 22에서 돌립니다.
- 소개 글을 이미지로 바꾼 [시연 PR](https://github.com/Chunwol/genrank-fix/pull/1)은 `exam` 검사에서 실패합니다.
- 새 Claude Code 세션에 가상의 펜션 사이트를 맡겼을 때 2분 32초 동안 점검 문제 11개가 0개가 됐고, 시험은 3문제 중 2문제를 맞혔습니다. 근거가 없는 자쿠지 질문은 지어내지 않고 빈칸으로 두었습니다. 한 번 실행한 결과입니다.

## 비슷한 도구와 다른 점

AI 검색용으로 사이트를 점검하는 스킬은 이미 많습니다. [geo-seo-claude](https://github.com/zubair-trabzada/geo-seo-claude)가 대표적이고 점검 범위도 더 넓습니다. 사이트 구조를 점수로 매기는 CI 도구도 있습니다. genrank-fix는 구조 점수가 아니라, GenRank.com이 AI에게 실제로 묻는 질문의 답이 내 사이트에 있는지를 채점합니다.

## 한계

- 사이트가 읽히는 상태를 고칠 뿐, AI 추천 순위가 오른다고 보장하지 않습니다.
- 질문과 사이트의 대조는 낱말 비교입니다. 같은 뜻의 다른 표현은 놓칩니다.
- 방화벽이나 CDN의 봇 차단은 다 잡아내지 못합니다.
- 시험 점수는 사이트가 답을 갖고 있는지를 뜻합니다. AI가 실제로 추천할지는 알 수 없습니다.
- 체험 페이지의 질문과 이름은 2026-12-20 주의 실제 GenRank.com 데이터이고, 펜션 사이트는 가상입니다.

## 데이터와 키

- 키는 `~/.config/genrank-fix/key`에 저장하고(환경 변수 `GENRANK_API_KEY`가 있으면 그것을 먼저 씁니다) `www.genrank.com`에만 보냅니다. 응답은 `~/.cache/genrank-fix`에 24시간 저장합니다.
- 보고서 한 번에 API를 최대 5회 호출합니다(재시도 제외).
- 순위 데이터 출처: GenRank.com. 이 프로젝트는 GenRank.com이 만들거나 보증한 도구가 아닙니다.

## 개발

```bash
npm test
```

`node tools/exams.mjs`는 체험 페이지의 문제를 GenRank.com API로 새로 받습니다.

체험 페이지와 스킬은 같은 점검 코드([core.mjs](../skills/genrank-fix/scripts/core.mjs))를 씁니다.

## 라이선스

[MIT](../LICENSE). GenRank.com 데이터에는 [GenRank.com 이용약관](https://www.genrank.com/terms#data-license)이 적용됩니다.
