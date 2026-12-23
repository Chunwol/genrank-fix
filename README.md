# genrank-fix

AI가 내 브랜드를 어떻게 답하는지 [GenRank.com](https://www.genrank.com/)에서 확인하고, 내 사이트 코드에서 AI가 읽지 못하는 부분을 찾아 **직접 고치는** 에이전트 스킬입니다.

**[설치 없이 체험하기](https://chunwol.github.io/genrank-fix/)**

![체험 페이지 화면](demo/preview.png)

## 하는 일

1. **AI의 답을 읽습니다.** GenRank.com API로 질문별 AI 언급 횟수, 카테고리 순위, 인용된 출처를 가져옵니다.
2. **내 사이트와 잇습니다.** 사람들이 AI에게 하는 질문의 말이 내 사이트에 있는지, 언급이 적은 AI의 검색 크롤러가 막혀 있지 않은지 나란히 보여 줍니다.
3. **소스를 고칩니다.** 크롤러 차단, noindex, 빈 본문, 제목, 구조화 데이터, 사이트맵을 고칩니다. 모르는 사실은 지어내지 않고 물어봅니다.
4. **다시 점검합니다.** 고친 것과 남은 것을 비교합니다.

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
genrank-fix로 우리 사이트 고쳐줘. 이름은 예시빵집이야.
genrank-fix로 점검하고 고치는 법만 알려줘. 이름은 예시빵집이야.
```

## 직접 고치는 법

[체험 페이지](https://chunwol.github.io/genrank-fix/)의 항목마다 넣을 코드가 있고, 프레임워크별 위치는 [fixes.md](skills/genrank-fix/references/fixes.md)에 있습니다.

## 스크립트만 쓰기

`skills/genrank-fix/scripts` 폴더에서 실행합니다.

```bash
node connect.mjs                                        # 키 연결 (--status 확인, --remove 삭제)
node check.mjs ./my-site --brand "예시빵집"              # 한 번에 확인
node check.mjs http://localhost:3000 --brand "예시빵집" --page /about
node audit.mjs ./my-site                                # 사이트만 점검
node genrank.mjs report "브랜드명"                       # AI 답변만 조회
node genrank.mjs category "치과"                         # 업종의 질문과 출처
```

## 비슷한 도구와 다른 점

AI 검색용으로 사이트를 점검하는 스킬은 이미 많습니다. [geo-seo-claude](https://github.com/zubair-trabzada/geo-seo-claude)가 대표적이고 점검 범위도 더 넓습니다. genrank-fix는 GenRank.com이 매주 측정하는 한국어 질문과 AI별 언급 횟수를 고칠 순서를 정하는 데 씁니다.

## 한계

- 사이트가 읽히는 상태를 고칠 뿐, AI 추천 순위가 오른다고 보장하지 않습니다.
- 질문과 사이트의 대조는 낱말 비교입니다. 같은 뜻의 다른 표현은 놓칩니다.
- 방화벽이나 CDN의 봇 차단은 다 잡아내지 못합니다.
- 체험 페이지의 순위 표는 아직 가상 데이터입니다. 화면에도 그렇게 표시합니다.

## 데이터와 키

- 키는 `~/.config/genrank-fix/key`에 저장하고(환경 변수 `GENRANK_API_KEY`가 있으면 그것을 먼저 씁니다) `www.genrank.com`에만 보냅니다. 응답은 `~/.cache/genrank-fix`에 24시간 저장합니다.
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
