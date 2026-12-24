// data/의 저장한 GenRank.com 응답과 인허가 기록을 맞춰 dist/에 정적 페이지를 만든다. 네트워크를 쓰지 않는다.
// 사용법: node tools/build.mjs
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { checkAnswers, checkRegister } from './check-data.mjs';
import { ADDRESS, building, CLOSED, LICENSED, NAME, PHONE, STATUS, X, Y, areaOf, judge, nameKey, namesIn, near, placeOf, roadAfter, rowsIn, sayDate, showDate, showPhone } from '../site/match.mjs';
import { GENRANK, LABEL, ORDER, dayText, entityUrl, esc, eun, explain, mapSvg, nearRow, questionUrl, report, resultRow, stamped, summary } from '../site/view.mjs';

const ROOT = path.join(import.meta.dirname, '..');
const DIST = path.join(ROOT, 'dist');
const SITE = 'https://chunwol.github.io/genrank-fix/';
const REPO = 'https://github.com/Chunwol/genrank-fix';
const json = async (name) => JSON.parse(await readFile(path.join(ROOT, 'data', name), 'utf8'));
const [answers, register] = [await json('answers.json'), await json('register.json')];
checkAnswers(answers);
checkRegister(register);
const { models, week } = answers;

// 지도 서비스나 예약 화면처럼 병원이 아닌 이름은 세지 않는다.
const NOT_CLINIC = /^(네이버|카카오|당근|구글|펫맵|강아지맵)/;
const short = (label) => label.replace(/(특별자치시|특별자치도|광역시|특별시)$/, '').replace(/^(\S+)시 (\S+구)$/, '$1 $2');
const nextWeek = new Date(Date.parse(week) + 7 * 864e5).toISOString().slice(0, 10);
const daysAgo = (n) => new Date(Date.parse(register.updated) - n * 864e5).toISOString().slice(0, 10);
const bySido = Map.groupBy(register.rows, (r) => placeOf(r[ADDRESS]).sido);
const isOpen = (r) => r[STATUS] === 0;

const regions = answers.regions.map((raw) => {
  const area = areaOf(raw);
  const rows = bySido.get(area.sido) ?? [];
  const local = rowsIn(rows, area);
  if (!local.length) throw new Error(`${raw.name}: 인허가 기록이 한 건도 없습니다. 주소 체계가 바뀌었는지 확인하세요.`);
  const label = short(area.label);
  const judged = raw.names.filter((n) => !NOT_CLINIC.test(n.name)).map((n) => ({ name: n.name, n, j: judge(n.name, rows, area, n.roads) }))
    .sort((a, b) => ORDER.indexOf(a.j.state) - ORDER.indexOf(b.j.state) || b.n.mentions - a.n.mentions);
  return { ...raw, area, rows, local, live: local.filter(isOpen), label, judged, path: `r/${raw.slug}/` };
});
// 지역을 정하지 않고 물은 전국 질문. 전국 기록에서 찾는다.
const questions = answers.questions.map((raw) => {
  const area = { sido: '', sigungu: '' };
  const judged = raw.names.filter((n) => !NOT_CLINIC.test(n.name)).map((n) => ({ name: n.name, n, j: judge(n.name, register.rows, area, n.roads) }))
    .sort((a, b) => ORDER.indexOf(a.j.state) - ORDER.indexOf(b.j.state) || b.n.mentions - a.n.mentions);
  return { ...raw, area, rows: register.rows, label: '전국', question: { slug: raw.slug, text: raw.text }, judged, path: `q/${raw.slug}/` };
});
const everyone = regions.flatMap((r) => r.judged.map((x) => ({ ...x, r })));
const pickState = (...s) => everyone.filter((x) => s.includes(x.j.state));
const closed = pickState('closed', 'paused').sort((a, b) => b.n.ai.length - a.n.ai.length || b.j.row[CLOSED].localeCompare(a.j.row[CLOSED]));
const renamed = pickState('renamed');
const far = pickState('far').sort((a, b) => b.n.mentions - a.n.mentions);
// 정확도 확인: 이름만으로 영업 중 기록과 맞춘 곳 가운데, AI가 주소를 하나만 적은 곳은 그 주소가 기록과 같은지 센다.
const addressed = regions.flatMap((r) => r.judged.filter((x) => x.n.roads.length === 1).map((x) => [x.n.roads[0], judge(x.name, r.rows, r.area)])).filter(([, j]) => j.state === 'open');
const agreed = addressed.filter(([road, j]) => building(j.row[ADDRESS]).endsWith(road)).length;
const nationClosed = questions.flatMap((r) => r.judged.map((x) => ({ ...x, r }))).filter((x) => ['closed', 'paused'].includes(x.j.state));
const liveAll = new Set(regions.flatMap((r) => r.live));
const namedAll = new Set(everyone.filter((x) => ['open', 'similar', 'renamed', 'far'].includes(x.j.state)).map((x) => x.j.row).filter((row) => liveAll.has(row)));
const silent = liveAll.size - namedAll.size;

const files = [];
const out = async (file, text) => { const full = path.resolve(DIST, file); if (!full.startsWith(DIST + path.sep)) throw new Error(`dist 밖에는 쓰지 않습니다: ${file}`); await mkdir(path.dirname(full), { recursive: true }); await writeFile(full, text); };

const CATEGORY = `c/${answers.category.key}/`;
const NAV = [['r/', '지역'], ['found/', '폐업'], [CATEGORY, '질문'], ['#saved', '저장']];
async function page(url, { title, description, body, file = `${url}index.html`, root = '../'.repeat(url.split('/').length - 1) }) {
  const canonical = `${SITE}${url.split('/').map(encodeURIComponent).join('/')}`;
  if (file !== '404.html') files.push(canonical);
  await out(file, `<!doctype html>
<html lang="ko" data-root="${root}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${canonical}">
<meta property="og:site_name" content="가기 전에">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="website">
<meta property="og:locale" content="ko_KR">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${SITE}og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#00583c">
<link rel="icon" href="${root}icon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Gothic+A1:wght@500;700;900&display=swap">
<link rel="stylesheet" href="${root}style.css">
<script type="module" src="${root}app.mjs"></script>
</head>
<body>
<a class="skip" href="#main">본문으로</a>
<header class="top"><a class="brand" href="${root}">가기 전에</a><nav aria-label="메뉴">${NAV.map(([href, text]) => `<a href="${root}${href}">${text}</a>`).join('')}</nav></header>
<main id="main">
<p id="late" class="late" data-week="${week}" hidden>${dayText(week)} 주 측정까지만 반영된 화면입니다. 더 새로운 답은 <a href="${GENRANK}/c/${answers.category.key}">GenRank.com</a>에서 볼 수 있습니다.</p>
${typeof body === 'function' ? body(root) : body}
</main>
<footer>
<p><b>위급하면 이 화면보다 전화가 먼저입니다.</b> 인허가 기록에는 진료 시간이 없습니다. 밤에 문을 여는지는 전화로 확인하세요.</p>
<p>AI 답변: Source: <a href="${GENRANK}">GenRank.com</a>, ${dayText(week)} 주 측정. 영업 상태: <a href="${register.url}">${register.source}</a>, ${showDate(register.updated)}까지. 두 자료를 맞춘 결과와 숫자는 이 사이트가 계산한 것이며 GenRank.com의 순위나 보증이 아닙니다.</p>
<p><a href="${REPO}">소스 코드</a> <a href="${REPO}/issues/new?title=${encodeURIComponent('기록이 다릅니다: ')}">틀린 곳 알리기</a> <a href="${root}demo/">병원 홈페이지를 고치는 도구</a></p>
</footer>
</body>
</html>
`);
}

const aiOf = (x, r) => ({ count: x.n.ai.length, total: r.asked, slug: x.n.slug });
const source = (r) => `<p class="source">AI 답변: <a href="${questionUrl(r.question.slug)}">GenRank.com "${esc(r.question.text)}"</a>, ${dayText(week)} 주 측정. 영업 상태: <a href="${register.url}">행정안전부 인허가 기록</a>, ${showDate(register.updated)}까지.</p>`;
const regionLink = (r, root) => `<a href="${root}${esc(r.path)}">${esc(r.label)}</a>`;

/** 찾은 사실 한 줄: 누가, 언제 문을 닫았고, 어떤 AI가 아직 답하는지. */
const finding = (x, root) => `<li class="row ${x.j.state}"><p class="stamp"><b>${LABEL[x.j.state]}</b>${x.j.state === 'closed' ? `<span>${showDate(x.j.row[CLOSED])}</span>` : ''}</p><div>
<h3><a href="${root}h/${encodeURIComponent(x.n.slug)}/">${esc(x.name)}</a> <small>${regionLink(x.r, root)}</small></h3>
<p>${esc(explain(x.name, x.j, x.r.label))}</p>
${(x.n.quotes ?? []).filter(([, q]) => q.length > 20).sort((a, b) => b[1].length - a[1].length).slice(0, 1).map(([i, q]) => `<blockquote>${esc(q.replace(/\s+([.,])/g, '$1'))}<cite>${esc(models[i].name)}의 답, ${dayText(week)} 주</cite></blockquote>`).join('')}
<p class="ai">${dayText(week)} 주에 이 이름을 답한 AI: ${x.n.ai.map((i) => `<a href="${root}ai/${aiSlug(models[i])}/">${esc(models[i].name)}</a>`).join(', ')}${x.j.address ? '. 답에 적힌 주소까지 폐업한 곳과 같습니다' : ''}. <a href="${questionUrl(x.r.question.slug)}">${dayText(week)} 주 답변 원문</a>, <a href="${entityUrl(x.n.slug)}">GenRank.com의 이 병원</a></p></div></li>`;

const aiSlug = (m) => m.id.split('/').at(-1).replace(/[^a-z0-9]+/gi, '-').toLowerCase();
const perAi = models.map((m, i) => { const mine = everyone.filter((x) => x.n.ai.includes(i)); const count = (...s) => mine.filter((x) => s.includes(x.j.state)).length; return { m, mine, total: mine.length, open: count('open'), closed: count('closed', 'paused'), far: count('far'), check: count('unknown', 'similar', 'renamed') }; });

function aiTable(root) {
  return `<div class="table" tabindex="0" role="region" aria-label="AI별 결과"><table><thead><tr><th scope="col">AI</th><th scope="col">답한 이름</th><th scope="col">영업 중</th><th scope="col">폐업</th><th scope="col">다른 지역</th><th scope="col">확인 필요</th></tr></thead><tbody>${perAi.map((a) => `<tr><th scope="row"><a href="${root}ai/${aiSlug(a.m)}/">${esc(a.m.name)}</a></th><td>${a.total}</td><td>${a.open}</td><td class="${a.closed ? 'bad' : ''}">${a.closed}</td><td>${a.far}</td><td>${a.check}</td></tr>`).join('')}</tbody></table></div>`;
}

// ---- 첫 화면
const sampleRegion = regions.find((r) => r.slug === answers.sample.region);
const sampleText = answers.sample.text.replace(/\*\*/g, '');
const sampleJudged = namesIn(sampleText, sampleRegion.rows, sampleRegion.area).map((name, i, all) => ({ name, j: judge(name, sampleRegion.rows, sampleRegion.area, roadAfter(sampleText, name, all, sampleRegion.area)) })).sort((a, b) => ORDER.indexOf(a.j.state) - ORDER.indexOf(b.j.state));
const namedOf = (r) => Object.fromEntries(r.judged.map((x) => [nameKey(x.name), [x.n.ai.length, x.n.slug, x.name, ...(x.j.state !== 'open' && x.n.roads.length ? [x.n.roads] : [])]]));

const areas = [...bySido].flatMap(([sido, rows]) => {
  const groups = Map.groupBy(rows.filter(isOpen), (r) => placeOf(r[ADDRESS]).sigungu);
  const center = (list) => { const at = list.filter((r) => r[X]); return at.length ? [X, Y].map((i) => Math.round(at.reduce((s, r) => s + r[i], 0) / at.length)) : null; };
  const whole = regions.find((r) => r.area.sido === sido && !r.area.sigungu && !r.area.gu);
  const list = [...groups].filter(([name]) => name).map(([sigungu, own]) => ({ sido, sigungu, at: center(own), region: regions.find((r) => r.area.sido === sido && r.area.sigungu === sigungu) }));
  // "성남시 분당구"처럼 구로 나뉜 시는 시 전체로도 고를 수 있게 한다.
  for (const city of new Set(list.filter((a) => a.sigungu.includes(' ')).map((a) => a.sigungu.split(' ')[0]))) if (!groups.has(city)) list.push({ sido, sigungu: city, at: null, region: regions.find((r) => r.area.sido === sido && r.area.sigungu === city) });
  list.sort((a, b) => a.sigungu.localeCompare(b.sigungu, 'ko'));
  return [...(whole || !list.length ? [{ sido, sigungu: '', at: list.length ? null : center(rows.filter(isOpen)), region: whole }] : []), ...list];
});
const sidos = [...bySido.keys()];
const options = sidos.map((sido) => `<optgroup label="${esc(sido)}">${areas.filter((a) => a.sido === sido).map((a) => `<option value="${esc(`${a.sido}|${a.sigungu}`)}"${a.region === sampleRegion ? ' selected' : ''}>${esc(a.sigungu || `${a.sido} 전체`)}</option>`).join('')}</optgroup>`).join('');
const top = closed[0];

const askNote = (q) => `<span>${summary(q.judged)} <a href="${questionUrl(q.slug)}">GenRank.com 질문</a>, ${dayText(week)} 주</span>`;
const regionList = (root) => `<ul class="places">${regions.map((r) => { const bad = r.judged.filter((x) => ['closed', 'paused'].includes(x.j.state)).length; return `<li><a href="${root}${esc(r.path)}">${esc(r.label)}</a>${bad ? ` <b>폐업 ${bad}</b>` : ''}</li>`; }).join('')}</ul><p class="source">빨간 숫자는 <a href="${GENRANK}/c/${answers.category.key}">GenRank.com 동물병원 카테고리</a> ${dayText(week)} 주 답변에 나온 폐업한 병원 수입니다.</p>`;

await rm(DIST, { recursive: true, force: true });

const recent = (n) => ({ opened: register.rows.filter((r) => isOpen(r) && r[LICENSED] >= daysAgo(n)).length, shut: register.rows.filter((r) => r[STATUS] === 1 && r[CLOSED] >= daysAgo(n)).length });
const month = recent(30);
const freshClosed = closed.filter((x) => x.n.fresh);
const freshNames = everyone.filter((x) => x.n.fresh).length;
const night = questions.find((q) => q.slug.includes('24h')) ?? questions[0];
const homeText = report(sampleJudged, sampleRegion.label, register.updated);
await page('', {
  title: '가기 전에 | AI가 알려준 동물병원, 폐업했는지 확인하기',
  description: `ChatGPT나 네이버 AI가 추천한 동물병원이 지금도 영업 중인지 전국 인허가 기록과 맞춰 봅니다. ${dayText(week)} 주 AI의 답에는 문 닫은 병원 ${closed.length}곳이 들어 있었습니다.`,
  body: (root) => `<section class="hero"><div class="sign"><h1>AI가 알려준 동물병원,<br>폐업했는지 확인하세요</h1><a class="plate" href="found/"><span>${dayText(week)} 주 AI의 답</span><b>폐업 ${closed.length}곳</b><span>${closed.slice(0, 3).map((x) => `${esc(x.r.label.replace(/시$/, ''))} ${esc(x.name.replace(/\s*\(.*\)/, ''))}`).join('<br>')}</span></a></div>
<p class="lead">밤에 강아지나 고양이가 아파 AI에게 병원을 물었다면, 집을 나서기 전에 그 답을 붙여 넣으세요.</p></section>
<div class="desk home">
<form id="check" class="ask" action="#results">
<div class="pick"><label for="region">지역</label><select id="region">${options}</select><button type="button" id="locate">내 위치로</button></div>
<label for="answer">AI가 준 답이나 병원 이름</label>
<textarea id="answer" rows="5" maxlength="20000" spellcheck="false" placeholder="ChatGPT나 네이버 AI의 답을 여기에 붙여 넣으세요"></textarea>
<div class="go"><button class="main" type="submit">폐업했는지 확인</button></div>
<p id="status" role="status"></p>
<p class="hint">답이 없으면 지역만 고르세요. AI가 그 지역에서 답한 병원을 보여 드립니다. 전국 인허가 기록 ${register.rows.length.toLocaleString('ko')}건과 맞춥니다.</p>
</form>
<section id="results" aria-labelledby="results-title">
<h2 id="results-title" tabindex="-1">예시: ${esc(models[answers.sample.model].name)}가 답한 ${esc(sampleRegion.label.replace(/시$/, ''))} 병원 ${sampleJudged.length}곳</h2>
<p id="results-sum" class="sum">${summary(sampleJudged)}</p>
<ul id="rows" class="rows">${sampleJudged.map(({ name, j }) => { const hit = namedOf(sampleRegion)[nameKey(name)]; return resultRow(name, j, { region: sampleRegion.label, root, week, ai: hit ? { count: hit[0], total: sampleRegion.asked, slug: hit[1] } : null }); }).join('')}</ul>
<div id="map">${mapSvg(sampleRegion.local, sampleJudged, sampleRegion.label, { question: questionUrl(sampleRegion.question.slug), week })}</div>
<p id="from" class="source">AI 답변: <a href="${questionUrl(sampleRegion.question.slug)}">GenRank.com "${esc(sampleRegion.question.text)}"</a>, ${dayText(week)} 주 측정. 영업 상태: <a href="${register.url}">행정안전부 인허가 기록</a>, ${showDate(register.updated)}까지.</p>
</section>
<section id="answer-check"><h2>답에 표시하면 이렇습니다</h2><div id="stamped" class="stamped">${stamped(sampleText, sampleJudged, sampleRegion.area)}</div><p class="go"><button type="button" id="copy" data-text="${esc(homeText)}" hidden>확인한 결과 복사</button></p><p class="hint">가족에게 보내거나, AI에게 다시 물을 때 함께 붙여 넣으세요. 예시 원문: <a href="${questionUrl(sampleRegion.question.slug)}">GenRank.com "${esc(sampleRegion.question.text)}"</a>, ${dayText(week)} 주.</p></section>
</div>
<noscript><p class="late">자바스크립트가 꺼져 있어 새 글은 확인할 수 없습니다. 아래 <a href="r/">지역별 결과</a>는 그대로 볼 수 있습니다.</p></noscript>
<section id="near" hidden><h2>지금 위치에서 가까운 영업 중 병원</h2><p>인허가 기록에 영업 중으로 올라 있는 곳입니다. 지금 문을 열었는지는 전화로 확인하세요.</p><ul id="near-rows" class="rows"></ul></section>
<section id="saved"><h2>우리 동네 병원을 미리 저장해 두세요</h2><p id="saved-empty">아프지 않은 날 저장해 두면 급한 밤에 찾지 않아도 됩니다. 다시 올 때마다 새 기록으로 아직 영업 중인지 확인하고, 전화번호는 휴대폰 연락처로 옮길 수 있습니다.</p><ul id="saved-rows" class="rows" hidden></ul><p class="go"><button type="button" id="remind" hidden>매달 확인할 날을 달력에 넣기</button></p></section>
<section class="facts"><h2>AI의 답에 문 닫은 병원 ${closed.length}곳이 들어 있었습니다</h2>
<p>${dayText(week)} 주에 AI ${models.length}곳이 ${regions.length}개 지역에서 답한 이름 ${everyone.length.toLocaleString('ko')}개를 <a href="${GENRANK}/c/${answers.category.key}">GenRank.com</a>에서 받아 인허가 기록과 하나씩 맞췄습니다. ${esc(top.r.label)}의 ${esc(eun(top.name))} ${sayDate(top.j.row[CLOSED])}에 폐업했는데도 AI ${top.n.ai.length}곳이 답했습니다.</p>
<ul class="rows">${closed.slice(0, 4).map((x) => finding(x, root)).join('')}</ul>
<p><a class="more" href="found/">문 닫은 곳 ${closed.length}곳과 이름이 바뀐 곳 모두 보기</a></p>
<h2>영업 중인 병원 10곳 중 ${Math.floor(silent / liveAll.size * 10)}곳은 어느 AI의 답에도 없었습니다</h2>
<p>같은 ${regions.length}개 지역에서 영업 중인 동물병원은 ${liveAll.size.toLocaleString('ko')}곳입니다. AI ${models.length}곳의 ${dayText(week)} 주 답을 모두 합쳐도 기록과 이름이 맞은 곳은 ${namedAll.size.toLocaleString('ko')}곳이고, ${silent.toLocaleString('ko')}곳은 나오지 않았습니다. 집 앞 병원이 답에 없어도 없는 병원은 아닙니다. 지역 화면의 지도에서 옅은 점으로 볼 수 있습니다.</p>
<p class="source">AI 답변: <a href="${GENRANK}/c/${answers.category.key}">GenRank.com 동물병원 카테고리</a>, ${dayText(week)} 주. 비율은 이 사이트가 인허가 기록과 맞춰 계산했습니다.</p>
</section>
<section><h2>지난주와 달라진 점</h2><p>${dayText(week)} 주에 새로 나온 병원 이름은 ${freshNames}개이고, 그중 ${freshClosed.length}곳은 이미 폐업한 곳입니다${freshClosed.length ? `(${freshClosed.slice(0, 4).map((x) => `<a href="${root}h/${encodeURIComponent(x.n.slug)}/">${esc(x.r.label)} ${esc(x.name.replace(/\s*\(.*\)/, ''))}</a>`).join(', ')})` : ''}. 최근 30일 동안 전국에서 동물병원 ${month.opened}곳이 문을 열고 ${month.shut}곳이 닫았습니다. 다음 측정은 ${dayText(nextWeek)} 일요일입니다.</p>
<p class="source">AI 답변: <a href="${GENRANK}/c/${answers.category.key}">GenRank.com 동물병원 카테고리</a>, ${dayText(answers.previous)} 주와 ${dayText(week)} 주. 개업과 폐업: <a href="${register.url}">행정안전부 인허가 기록</a>.</p></section>
<section><h2>증상이나 상황으로 찾기</h2><p>지역을 정하지 않고 물었을 때 AI가 답한 병원입니다.</p><ul class="asks">${[night, ...questions.filter((q) => q !== night)].map((q) => `<li><a href="${root}${esc(q.path)}">${esc(q.text)}</a>${askNote(q)}</li>`).join('')}</ul></section>
<section><h2>지역으로 찾기</h2>${regionList(root)}</section>`,
});

// ---- 카테고리와 전국 질문
await page(CATEGORY, {
  title: `동물병원을 AI에게 묻는 질문 ${questions.length + regions.length}개 | 가기 전에`, description: `야간 응급, 고양이 전문, 슬개골 수술처럼 사람들이 AI에게 묻는 동물병원 질문과 그 답에 나온 병원의 영업 상태입니다. ${dayText(week)} 주 측정.`,
  body: (root) => `<h1>동물병원, 어떻게 물어보셨나요?</h1><p class="lead">질문을 고르면 AI ${models.length}곳이 답한 병원이 아직 영업 중인지 볼 수 있습니다.</p>
<ul class="asks">${[night, ...questions.filter((q) => q !== night)].map((q) => `<li><a href="${root}${esc(q.path)}">${esc(q.text)}</a>${askNote(q)}</li>`).join('')}</ul>
<h2>지역을 정해 물었을 때</h2>${regionList(root)}<h2>답한 AI로 나눠 보기</h2><p><a href="${root}ai/">AI마다 문 닫은 병원을 몇 곳 답했는지 보기</a></p>
<p class="source"><a href="${GENRANK}/c/${answers.category.key}">GenRank.com 동물병원 카테고리</a>, ${dayText(week)} 주 측정.</p>`,
});
for (const q of questions) {
  await page(q.path, {
    title: `${q.text} AI가 답한 ${q.judged.length}곳 영업 확인 | 가기 전에`, description: `"${q.text}"에 AI가 답한 동물병원 ${q.judged.length}곳이 지금도 영업 중인지 인허가 기록과 맞췄습니다. ${summary(q.judged)} ${dayText(week)} 주 측정.`,
    body: (root) => `<p class="crumb"><a href="${root}${CATEGORY}">질문</a></p><h1>${esc(q.text)}</h1><p class="lead">AI ${q.asked}곳이 답한 이름 ${q.judged.length}개를 전국 기록에서 찾았습니다. ${summary(q.judged)} 같은 이름이 여러 도시에 있을 수 있으니 주소를 꼭 보세요.</p>${source(q)}
<ul class="rows">${q.judged.map((x) => resultRow(x.name, x.j, { region: '전국', root, week, ai: aiOf(x, q) })).join('')}</ul>`,
  });
}

// ---- 지역(질문)
await page('r/', {
  title: `지역별 AI 추천 동물병원 ${regions.length}곳 | 가기 전에`, description: `전국 ${regions.length}개 지역에서 AI가 추천한 동물병원이 영업 중인지 매주 확인합니다. ${dayText(week)} 주 결과입니다.`,
  body: (root) => `<h1>어느 지역 동물병원을 찾으세요?</h1><p class="lead">GenRank.com이 매주 "○○ 동물병원 추천해 줘"라고 AI ${models.length}곳에 묻는 지역입니다. 다른 지역은 <a href="${root}">첫 화면</a>에서 AI의 답을 붙여 넣으면 확인할 수 있습니다.</p>${regionList(root)}<p class="source"><a href="${GENRANK}/c/${answers.category.key}">GenRank.com 동물병원 카테고리</a>, ${dayText(week)} 주 측정.</p>`,
});

for (const r of regions) {
  const bad = r.judged.filter((x) => ['closed', 'paused'].includes(x.j.state));
  const fresh = r.judged.filter((x) => x.n.fresh);
  const dropped = (r.dropped ?? []).filter(([, n]) => !NOT_CLINIC.test(n));
  const linked = (list) => `${list.slice(0, 6).map(([slug, name]) => `<a href="${entityUrl(slug)}">${esc(name)}</a>`).join(', ')}${list.length > 6 ? ` 등 ${list.length}곳` : ''}`;
  const seen = new Set(r.judged.map((x) => x.j.row));
  const quiet = r.live.filter((row) => !seen.has(row)).sort((a, b) => a[NAME].localeCompare(b[NAME], 'ko'));
  const opened = r.live.filter((row) => row[LICENSED] >= daysAgo(90)).sort((a, b) => b[LICENSED].localeCompare(a[LICENSED]));
  const shut = r.local.filter((row) => row[STATUS] === 1 && row[CLOSED] >= daysAgo(90)).sort((a, b) => b[CLOSED].localeCompare(a[CLOSED]));
  const list = (rows, date) => `<ul class="plain-list">${rows.map((row) => `<li><b>${esc(row[NAME])}</b> ${date ? `${showDate(row[date])}, ` : ''}${esc(row[ADDRESS])}${!date && row[PHONE] ? ` <a href="tel:${row[PHONE]}">${showPhone(row[PHONE])}</a>` : ''}</li>`).join('')}</ul>`;
  await page(r.path, {
    title: `${r.label} 동물병원, AI가 추천한 ${r.judged.length}곳 영업 확인 | 가기 전에`,
    description: `"${r.question.text}"에 AI ${r.asked}곳이 답한 동물병원 ${r.judged.length}곳을 인허가 기록과 맞췄습니다. ${summary(r.judged)} ${dayText(week)} 주 측정.`,
    body: (root) => `<div class="sign small"><p>${dayText(week)} 주</p><h1>${esc(r.label)} 동물병원</h1></div>
<p class="lead">"${esc(r.question.text)}"라고 물었을 때 AI ${r.asked}곳이 답한 이름 ${r.judged.length}개를 확인했습니다. ${summary(r.judged)}</p>
<p><button type="button" id="share" hidden>이 결과 보내기</button></p>
<div class="desk wide"><section><h2>${bad.length ? '문 닫은 곳부터 보세요' : '추천된 병원'}</h2><ul class="rows">${r.judged.map((x) => resultRow(x.name, x.j, { region: r.label, root, week, ai: aiOf(x, r) })).join('')}</ul></section>
<aside>${mapSvg(r.local, r.judged, r.label, { question: questionUrl(r.question.slug), week })}${source(r)}
<h2>지난주와 달라진 점</h2>${r.dropped === null ? '<p>지난주 측정이 없어 비교하지 못했습니다.</p>' : `<p>${fresh.length ? `새로 나온 이름: ${linked(fresh.map((x) => [x.n.slug, x.name]))}.` : '새로 나온 이름은 없습니다.'}</p><p>${dropped.length ? `빠진 이름: ${linked(dropped)}.` : '빠진 이름은 없습니다.'}</p>`}<p>다음 측정은 ${dayText(nextWeek)} 일요일입니다.</p>
<h2>최근 석 달 사이</h2><p>${opened.length ? `새로 문을 연 곳 ${opened.length}곳` : '새로 문을 연 곳은 없습니다'}${opened.length ? '입니다' : ''}.</p>${opened.length ? list(opened, LICENSED) : ''}<p>${shut.length ? `문을 닫은 곳 ${shut.length}곳입니다.` : '문을 닫은 곳은 없습니다.'}</p>${shut.length ? list(shut, CLOSED) : ''}</aside></div>
${quiet.length ? `<section><h2>AI가 말하지 않은 영업 중인 병원 ${quiet.length}곳</h2><p>${esc(r.label)}에서 영업 중인 동물병원 ${r.live.length}곳 가운데 이번 주 AI의 답에 나오지 않은 곳입니다.</p><details><summary>이름과 주소 보기</summary>${list(quiet)}</details></section>` : ''}`,
  });
}

// ---- 병원(브랜드)
const hospitals = new Map([...questions.flatMap((r) => r.judged.map((x) => ({ ...x, r }))), ...everyone].map((x) => [x.n.slug, x]));
for (const { r, ...x } of hospitals.values()) {
  const { row } = x.j;
  const home = x.j.row?.[X] ? [x.j.row[X], x.j.row[Y]] : null;
  const others = home ? near(r.rows, home, 4).filter((n) => n.row !== row && n.row !== x.j.next).slice(0, 3) : [];
  const state = { open: '영업 중', closed: '폐업', paused: '영업 안 함', renamed: '이름 바뀜', far: `${r.label}에는 없음`, similar: '이름 확인 필요', unknown: '기록에서 못 찾음' }[x.j.state];
  await page(`h/${x.n.slug}/`, {
    title: `${x.name}: ${state} (${r.label}) | 가기 전에`,
    description: `AI ${x.n.ai.length}곳이 ${r.label} 동물병원으로 답한 ${x.name}의 인허가 기록입니다. ${explain(x.name, x.j, r.label)}`,
    body: (root) => `<p class="crumb"><a href="${root}${r.label === '전국' ? CATEGORY : 'r/'}">${r.label === '전국' ? '질문' : '지역'}</a> / <a href="${root}${esc(r.path)}">${esc(r.label === '전국' ? r.text : r.label)}</a></p><h1>${esc(x.name)}</h1>
<ul class="rows big">${resultRow(x.name, x.j, { region: r.label, root, week, tag: 'h2' })}</ul>
${row ? `<h2>인허가 기록</h2><dl><dt>기록된 이름</dt><dd>${esc(row[NAME])}</dd><dt>인허가</dt><dd>${showDate(row[LICENSED])}</dd>${row[CLOSED] ? `<dt>폐업</dt><dd>${showDate(row[CLOSED])}</dd>` : ''}<dt>주소</dt><dd>${esc(row[ADDRESS])}</dd></dl>` : ''}
<h2>이 이름을 답한 AI</h2><p>${dayText(week)} 주에 "<a href="${questionUrl(r.question.slug)}">${esc(r.question.text)}</a>"라고 물었을 때 이 이름을 답한 AI는 ${x.n.ai.map((i) => `<a href="${root}ai/${aiSlug(models[i])}/">${esc(models[i].name)}</a>`).join(', ')}입니다. 최근 4주 동안 모두 ${x.n.mentions}번 나왔습니다. <a href="${entityUrl(x.n.slug)}">GenRank.com에서 이 이름 보기</a></p>${(x.n.quotes ?? []).map(([i, q]) => `<blockquote>${esc(q.replace(/\s+([.,])/g, '$1'))}<cite>${esc(models[i].name)}의 답, ${dayText(week)} 주</cite></blockquote>`).join('')}
${others.length ? `<h2>가까운 영업 중 병원</h2><ul class="rows">${others.map((n) => nearRow(n)).join('')}</ul>` : ''}
${source(r)}`,
  });
}

// ---- AI
await page('ai/', { title: 'AI별 동물병원 답변 비교 | 가기 전에', description: `ChatGPT, Claude, Gemini, 네이버 AI가 답한 동물병원 가운데 폐업한 곳이 몇 곳인지 비교했습니다. ${dayText(week)} 주 측정.`,
  body: (root) => `<h1>AI마다 문 닫은 병원을 몇 곳 답했나</h1><p class="lead">${regions.length}개 지역에서 똑같이 묻고 받은 답입니다. 이름을 많이 말한 AI일수록 틀린 이름도 많아질 수 있으니 답한 이름 수와 함께 보세요.</p>${aiTable(root)}<p class="source"><a href="${GENRANK}/c/${answers.category.key}">GenRank.com 동물병원 카테고리</a>, ${dayText(week)} 주 답변을 이 사이트가 인허가 기록과 맞춰 센 값입니다. AI의 순위가 아닙니다.</p>` });
for (const a of perAi) {
  const wrong = a.mine.filter((x) => ['closed', 'paused', 'renamed'].includes(x.j.state));
  const away = a.mine.filter((x) => x.j.state === 'far').slice(0, 10);
  await page(`ai/${aiSlug(a.m)}/`, { title: `${a.m.name}의 동물병원 답 ${a.total}곳 중 폐업 ${a.closed}곳 | 가기 전에`, description: `${a.m.name}에게 ${regions.length}개 지역의 동물병원을 물어 받은 이름 ${a.total}개를 인허가 기록과 맞춘 결과입니다. ${dayText(week)} 주 측정.`,
    body: (root) => `<p class="crumb"><a href="${root}ai/">AI별</a></p><h1>${esc(a.m.name)}에게 동물병원을 물었더니</h1><p class="lead">이름 ${a.total}개 중 ${a.open}곳은 영업 중이고 ${a.closed}곳은 폐업했습니다. 나머지 ${a.total - a.open - a.closed}곳은 이름이 다르거나 다른 지역이거나 기록에서 찾지 못했습니다.</p>
<h2>문을 닫았거나 이름이 바뀐 곳</h2>${wrong.length ? `<ul class="rows">${wrong.map((x) => finding(x, root)).join('')}</ul>` : '<p>이번 주에는 없습니다.</p>'}
${away.length ? `<h2>물어본 지역에 없는 곳</h2><ul class="rows">${away.map((x) => finding(x, root)).join('')}</ul>` : ''}<p class="source"><a href="${GENRANK}/c/${answers.category.key}">GenRank.com 동물병원 카테고리</a>, ${dayText(week)} 주 측정.</p>` });
}

// ---- 찾은 곳
await page('found/', { title: `AI의 답에 나온 폐업 동물병원 ${closed.length}곳 | 가기 전에`, description: `${dayText(week)} 주에 AI가 답했지만 인허가 기록에는 폐업한 동물병원 ${closed.length}곳과 이름이 바뀐 ${renamed.length}곳입니다. 폐업일과 지금 영업 중인 곳을 함께 적었습니다.`,
  body: (root) => `<h1>AI의 답에 나온 폐업 동물병원 ${closed.length}곳</h1><p class="lead">이름이 똑같고, 같은 지역에 영업 중인 비슷한 이름도 없을 때만 폐업으로 셌습니다. 새로 이전해 아직 기록에 오르지 않은 곳이 있을 수 있습니다.</p><p>이름으로 맞춘 것이 맞는지 주소로 다시 확인했습니다. AI가 주소까지 적은 영업 중 병원 ${addressed.length}곳 가운데 ${agreed}곳(${(agreed / addressed.length * 100).toFixed(1)}%)은 인허가 기록의 주소도 같았습니다. 나머지는 이전했거나 AI가 주소를 틀렸거나 다른 병원을 맞춘 경우입니다.</p><ul class="rows">${closed.map((x) => finding(x, root)).join('')}</ul>
<h2>이름이 바뀐 ${renamed.length}곳</h2><ul class="rows">${renamed.map((x) => finding(x, root)).join('')}</ul>
<h2>전국 질문에 나온 폐업 병원</h2>${nationClosed.length ? `<ul class="rows">${nationClosed.map((x) => finding(x, root)).join('')}</ul>` : `<p>지역을 정하지 않은 질문 ${questions.length}개의 답에는 폐업한 곳이 없었습니다.</p>`}
<h2>물어본 지역에 없는 ${far.length}곳</h2><p>같은 이름이 같은 시도의 다른 시군구에서만 영업 중입니다. 가까운 옆 동네일 수도 있으니 주소를 보고 정하세요.</p><ul class="rows">${far.map((x) => finding(x, root)).join('')}</ul>` });

// 없는 주소는 깊이를 알 수 없어 절대 주소로 연결한다.
await page('', { file: '404.html', root: SITE, title: '없는 주소입니다 | 가기 전에', description: '주소를 다시 확인하세요.', body: `<h1>없는 주소입니다</h1><p>AI의 답은 매주 바뀌어, 지난주에 있던 병원 화면이 사라졌을 수 있습니다.</p><p><a href="${SITE}">첫 화면에서 병원 이름으로 확인하기</a></p>` });

// ---- 브라우저가 읽는 자료
const shard = (i) => `register/${i}.json`;
await out('data/index.json', JSON.stringify({ week, asked: Math.max(...regions.map((r) => r.asked)), updated: register.updated, files: Object.fromEntries(sidos.map((s, i) => [s, shard(i)])),
  areas: areas.map(({ region, ...a }) => (region ? { ...a, url: questionUrl(region.question.slug), ask: region.question.text, named: namedOf(region) } : a)) }));
for (const [i, sido] of sidos.entries()) await out(`data/${shard(i)}`, JSON.stringify(bySido.get(sido)));

for (const file of ['match.mjs', 'view.mjs', 'app.mjs', 'style.css', 'icon.svg', 'og.png']) await cp(path.join(ROOT, 'site', file), path.join(DIST, file));
await cp(path.join(ROOT, 'demo'), path.join(DIST, 'demo'), { recursive: true });
await cp(path.join(ROOT, 'skills'), path.join(DIST, 'skills'), { recursive: true });
files.push(`${SITE}demo/`);
await out('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${files.map((f) => `<url><loc>${f}</loc><lastmod>${answers.saved.slice(0, 10)}</lastmod></url>`).join('\n')}\n</urlset>\n`);
if (Date.now() - Date.parse(register.updated) > 30 * 864e5) console.log(`::warning::인허가 기록이 ${register.updated}에서 멈춰 있습니다. tools/register.mjs로 새 파일을 넣으세요.`);
console.log(`주소 확인 ${agreed}/${addressed.length}`);
console.log(`${files.length}쪽. 이름 ${everyone.length}개: 폐업 ${closed.length}, 이름 바뀜 ${renamed.length}, 다른 지역 ${far.length}. 영업 중 ${liveAll.size}곳 중 ${namedAll.size}곳 언급.`);
