# genrank-fix

AI가 내 브랜드를 어떻게 답하는지 [GenRank.com](https://www.genrank.com/)에서 확인하고, 내 사이트 코드에서 AI가 읽지 못하는 부분을 찾아 **직접 고치는** 에이전트 스킬입니다.

**[설치 없이 체험하기](https://chunwol.github.io/genrank-fix/)**

![체험 페이지 화면](demo/preview.png)

## 하는 일

1. GenRank.com API로 질문별 AI 언급 횟수, 카테고리 순위, 답변에 인용된 출처를 읽습니다.
2. 사이트를 자바스크립트 없이 읽어 크롤러 차단, noindex, 빈 본문, 제목, 구조화 데이터, 사이트맵을 점검합니다.
3. 프로젝트 소스를 고칩니다. 모르는 사실은 지어내지 않고 물어봅니다.
4. 다시 점검해 고친 것과 남은 것을 비교합니다.

학습용 크롤러(GPTBot, ClaudeBot, Google-Extended) 차단은 운영자의 선택으로 보고 바꾸지 않습니다.

## 설치

Claude Code:

```text
/plugin marketplace add Chunwol/genrank-fix
/plugin install genrank-fix@genrank-fix
```

Codex, Cursor 등 다른 에이전트:

```bash
npx skills add Chunwol/genrank-fix
```

Node.js 20 이상이 필요하고, 다른 패키지는 설치하지 않습니다.

순위를 조회하려면 [무료 키](https://www.genrank.com/api-key)를 받아 환경 변수 `GENRANK_API_KEY`에 넣으세요. 키가 없어도 사이트 점검과 수정은 됩니다.

## 사용

사이트 프로젝트에서 에이전트에게 말합니다.

```text
AI 검색에서 우리 가게가 잘 읽히게 고쳐줘. 이름은 예시빵집이야.
```

스크립트만 따로 쓸 수도 있습니다.

```bash
node skills/genrank-fix/scripts/audit.mjs ./my-site --brand "예시빵집"
node skills/genrank-fix/scripts/audit.mjs http://localhost:3000 --page /about
node skills/genrank-fix/scripts/genrank.mjs report "브랜드명"
node skills/genrank-fix/scripts/genrank.mjs category "치과"
```

## 한계

- 사이트가 읽히는 상태를 고칠 뿐, AI 추천 순위가 오른다고 보장하지 않습니다.
- 방화벽이나 CDN의 봇 차단은 다 잡아내지 못합니다.
- 체험 페이지의 순위 표는 아직 가상 데이터입니다. 화면에도 그렇게 표시합니다.

## 데이터와 키

- 키는 환경 변수에서만 읽고 `www.genrank.com`에만 보냅니다. 응답은 `~/.cache/genrank-fix`에 24시간 저장합니다.
- 보고서 한 번에 API를 최대 5회 호출합니다(재시도 제외).
- 순위 데이터 출처: GenRank.com. 이 프로젝트는 GenRank.com이 만들거나 보증한 도구가 아닙니다.

## 개발

```bash
npm test
npm run snapshot -- "브랜드1" "브랜드2"   # 체험 페이지의 표를 실제 데이터로 교체 (키 필요)
```

체험 페이지와 스킬은 같은 점검 코드([core.mjs](skills/genrank-fix/scripts/core.mjs))를 씁니다.

## 라이선스

[MIT](LICENSE). GenRank.com 데이터에는 [GenRank.com 이용약관](https://www.genrank.com/terms#data-license)이 적용됩니다.
