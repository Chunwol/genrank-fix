// data/의 저장한 GenRank.com 응답과 인허가 기록을 맞춰 dist/에 정적 페이지를 만든다. 네트워크를 쓰지 않는다.
// 사용법: node tools/build.js
import { cp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { checkAnswers, checkRegister } from './check-data.js';
import { pages, save } from './page.js';
import { ADDRESS, NOT_CLINIC, building, CLOSED, findLink, LICENSED, NAME, PHONE, STATUS, X, Y, areaOf, forPets, judge, nameKey, namesIn, near, placeOf, roadAfter, rowsIn, sayDate, showDate, showPhone } from '../src/match.js';
import { GENRANK, LABEL, ORDER, actions, dayText, entityUrl, esc, eun, explain, goTo, instead, mapSvg, nearRow, questionUrl, report, resultRow, stamped, summary, whyRow } from '../src/view.js';
import { ROW, SIGN, W, candidates, scene, slotsOf, toSvg } from '../src/lock.js';

const ROOT = path.join(import.meta.dirname, '..');
const DIST = path.join(ROOT, 'dist');
const SITE = 'https://chunwol.github.io/genrank-fix/';
const REPO = 'https://github.com/Chunwol/genrank-fix';
const json = async (name) => JSON.parse(await readFile(path.join(ROOT, 'data', name), 'utf8'));
const [answers, register] = [await json('answers.json'), await json('register.json')];
checkAnswers(answers);
checkRegister(register);
const { models, week } = answers;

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
  return { ...raw, area, rows, local, live: local.filter((row) => isOpen(row) && forPets(row)), label, judged, path: `r/${raw.slug}/` };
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


const CATEGORY = `c/${answers.category.key}/`;
const { page, urls } = pages({ site: SITE, repo: REPO, dist: DIST, week, category: answers.category.key, register });
const out = (file, text) => save(DIST, file, text);

const aiOf = (x, r) => ({ count: x.n.ai.length, total: r.asked, slug: x.n.slug });
const source = (r) => `<p class="source">AI 답변: <a href="${questionUrl(r.question.slug)}">GenRank.com "${esc(r.question.text)}"</a>, ${dayText(week)} 주 측정. 영업 상태: <a href="${register.url}">행정안전부 인허가 기록</a>, ${showDate(register.updated)}까지.</p>`;
const regionLink = (r, root) => `<a href="${root}${esc(r.path)}">${esc(r.label)}</a>`;

/** 찾은 사실 한 줄: 누가, 언제 문을 닫았고, 어떤 AI가 아직 답하는지. */
const finding = (x, root) => `<li class="row ${x.j.state}"><p class="stamp"><b>${LABEL[x.j.state]}</b>${x.j.state === 'closed' ? `<span>${showDate(x.j.row[CLOSED])}</span>` : ''}</p><div>
<h3><a href="${root}h/${encodeURIComponent(x.n.slug)}/">${esc(x.name)}</a> <small>${regionLink(x.r, root)}</small></h3>
<p>${esc(explain(x.name, x.j, x.r.label))}</p>
${(x.n.quotes ?? []).filter(([, q]) => q.length > 20).sort((a, b) => b[1].length - a[1].length).slice(0, 1).map(([i, q]) => `<blockquote>${esc(q.replace(/\s+([.,])/g, '$1'))}<cite>${esc(models[i].name)}의 답, ${dayText(week)} 주</cite></blockquote>`).join('')}
<p class="ai">${dayText(week)} 주에 이 이름을 답한 AI: ${x.n.ai.map((i) => `${esc(models[i].name)}`).join(', ')}${x.j.address ? '. 답에 적힌 주소까지 폐업한 곳과 같습니다' : ''}. <a href="${questionUrl(x.r.question.slug)}">${dayText(week)} 주 답변 원문</a>, <a href="${entityUrl(x.n.slug)}">GenRank.com의 이 병원</a></p>${['closed', 'paused'].includes(x.j.state) ? instead(x.j) : goTo(x.j) ? actions(goTo(x.j), true) : ''}${goTo(x.j) ? '' : `<p class="do"><a href="${esc(findLink(x.name, x.r.label))}">지도에서 찾기</a></p>`}</div></li>`;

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
const top = closed[0];

const askNote = (q) => `<span>${summary(q.judged)} <a href="${questionUrl(q.slug)}">GenRank.com 질문</a>, ${dayText(week)} 주</span>`;
const regionList = (root, list = regions) => `<ul class="places">${list.map((r) => { const bad = r.judged.filter((x) => ['closed', 'paused'].includes(x.j.state)).length; return `<li><a href="${root}${esc(r.path)}">${esc(r.label)}</a>${bad ? ` <a class="n" href="${questionUrl(r.question.slug)}" aria-label="${esc(r.label)} 답변 원문, GenRank.com">폐업 ${bad}</a>` : ''}</li>`; }).join('')}</ul><p class="source">빨간 숫자는 <a href="${GENRANK}/c/${answers.category.key}">GenRank.com 동물병원 카테고리</a> ${dayText(week)} 주 답변에 나온 폐업한 병원 수이고, 누르면 GenRank.com의 답변 원문이 열립니다.</p>`;

await rm(DIST, { recursive: true, force: true });

const recent = (n) => ({ opened: register.rows.filter((r) => isOpen(r) && r[LICENSED] >= daysAgo(n)).length, shut: register.rows.filter((r) => r[STATUS] === 1 && r[CLOSED] >= daysAgo(n)).length });
const month = recent(30);
const freshClosed = closed.filter((x) => x.n.fresh);
const freshNames = everyone.filter((x) => x.n.fresh).length;
const night = questions.find((q) => q.slug.includes('24h')) ?? questions[0];
const said = answers.phones.reduce((s, [n]) => s + n, 0);
const withPhone = answers.phones.reduce((s, [, n]) => s + n, 0);
const mute = answers.phones.flatMap(([n, p], i) => (n && !p ? [models[i].name] : []));
/** 지역마다 잠금화면에 처음 들어갈 세 곳. 첫 화면과 공유 그림이 같이 쓴다. */
const lockOf = (r) => { const { list, out: gone } = candidates(r.rows, r.area, r.judged.map((x) => ({ name: x.name, count: x.n.ai.length, slug: x.n.slug, roads: x.n.roads }))); return { gone, slots: slotsOf({ keep: [], drop: [] }, list) }; };
const signOf = (r, box, clock = null) => toSvg(scene({ pet: '', place: r.label, slots: lockOf(r).slots, updated: register.updated, clock }), { box });
const VIEW = [0, 84, W, 640];
const first = lockOf(sampleRegion);
const slotButtons = [0, 1, 2].map((i) => `<button type="button" class="slot" style="top:${((ROW.top + ROW.h * i - VIEW[1]) / VIEW[3] * 100).toFixed(2)}%;height:${(ROW.h / VIEW[3] * 100).toFixed(2)}%" aria-label="${esc(first.slots[i].row[NAME])}에 전화하고 밤 진료 적기"></button>`).join('');
await page('', {
  title: '가기 전에 | 아픈 밤에 전화할 동물병원 세 곳을 잠금화면에',
  description: `AI가 알려준 동물병원에서 폐업한 곳을 빼고, 전화할 세 곳을 휴대폰 잠금화면 한 장으로 만들어 줍니다. ${dayText(week)} 주 AI의 답에는 문 닫은 병원 ${closed.length}곳이 들어 있었습니다.`,
  og: 'home',
  body: (root) => `<p id="again" class="again" role="status" hidden></p>
<form id="maker" class="maker">
<div class="intro"><h1>아픈 밤에 찾지 말고<br>잠금화면에 걸어 두세요</h1>
<p class="lead">AI가 알려준 동물병원에서 문 닫은 곳을 빼고, 전화할 세 곳을 이미지 한 장에 담습니다.</p></div>
<div class="who"><div><label for="region">사는 곳</label><select id="region"><option value="${esc(`${sampleRegion.area.sido}|${sampleRegion.area.sigungu}`)}" selected>${esc(sampleRegion.area.sigungu)}</option></select></div><div><label for="pet">반려동물 이름</label><input id="pet" maxlength="10" placeholder="콩이" autocomplete="off"></div><button type="button" id="locate">내 위치로</button></div>
<div class="phone"><div id="sign" data-box="${VIEW.join(' ')}">${signOf(sampleRegion, VIEW, '2:47')}</div>${slotButtons}
<div id="ghost" class="ghost" style="top:${((ROW.top - VIEW[1]) / VIEW[3] * 100).toFixed(2)}%;height:${(ROW.h / VIEW[3] * 100).toFixed(2)}%" aria-hidden="true"${first.gone.length ? '' : ' hidden'}><span>AI가 답한 곳</span><b id="ghost-name">${esc(first.gone[0]?.name ?? '')}</b><i id="ghost-day">${first.gone.length ? `${showDate(first.gone[0].row[CLOSED])} 폐업` : ''}</i></div></div>
<button type="button" class="main" id="save">잠금화면 이미지 저장</button>
<div class="take"><p id="status" role="status"></p><p class="tip">병원을 누르면 전화하고, 밤에도 보는지 적을 수 있습니다. 안 보는 곳은 다음 병원으로 바뀝니다.</p>
<div class="go"><button type="button" id="send" hidden>가족에게 보내기</button><button type="button" id="contacts">연락처에 넣기</button></div></div>
<div class="reason"><h2>이 세 곳을 넣은 까닭</h2>
<ul id="why" class="why">${first.gone.slice(0, 3).map((g) => whyRow({ ...g, state: 'closed' }, { root, asked: sampleRegion.asked })).join('')}${first.slots.map((s) => whyRow({ ...s, name: s.row[NAME], state: 'open' }, { root, asked: sampleRegion.asked })).join('')}</ul>
<p>영업 중이고 전화번호가 있는 병원 가운데 이름에 "24시"가 있는 곳, 여러 AI가 답한 곳 순서로 넣었습니다. 이름에 24시가 있어도 밤에 안 볼 수 있어, 전화로 확인한 곳만 노란 글씨로 적힙니다.</p>
<p id="basis" class="source">AI의 답: <a href="${questionUrl(sampleRegion.question.slug)}">GenRank.com "${esc(sampleRegion.question.text)}"</a>, ${dayText(week)} 주. <a href="${root}${sampleRegion.path}">AI가 답한 ${esc(sampleRegion.label)} 병원 ${sampleRegion.judged.length}곳 모두 보기</a></p>
<h2>다시 열면 세 곳부터 확인합니다</h2><p>저장한 뒤 한 곳이라도 폐업하면 맨 위에 알리고 다음 병원으로 바꿉니다. 고른 병원과 이름은 이 기기에만 저장합니다.</p><p class="go"><button type="button" id="remind">매달 확인할 날을 달력에 넣기</button></p></div>
</form>
<dialog id="call" aria-labelledby="call-name"><button type="button" id="call-close" aria-label="닫기">✕</button><h2 id="call-name"></h2><p id="call-where" class="where"></p><p><a id="call-tel" class="call" href="tel:"></a></p>
<h3>이렇게 물어보세요</h3><ol><li>밤 12시에 가도 진료를 받을 수 있나요?</li><li>우리 아이도 보시나요? 고양이나 토끼는 안 보는 곳이 있습니다.</li><li>가기 전에 전화하면 바로 볼 수 있나요?</li></ol>
<h3>뭐라고 하던가요?</h3><div class="answers"><button type="button" data-answer="all">밤새 진료한대요</button><p class="until"><label for="until">밤에는</label><select id="until">${[21, 22, 23, 24, 25, 26, 27, 28].map((h) => `<option value="${h}"${h === 23 ? ' selected' : ''}>${h > 24 ? `새벽 ${h - 24}시` : `밤 ${h - 12}시`}</option>`).join('')}</select><button type="button" data-answer="until">까지 한대요</button></p><button type="button" data-answer="day">낮에만 한대요</button><button type="button" data-answer="silent">안 받아요</button><button type="button" data-answer="mine">이 병원은 빼기</button></div></dialog>
<noscript><p class="late">자바스크립트가 꺼져 있어 이미지를 만들 수 없습니다. <a href="r/">지역별 결과</a>는 그대로 볼 수 있습니다.</p></noscript>
<section class="paste"><div><h2>이미 AI에게 물어보셨나요?</h2>
<form id="check"><label for="answer">받은 답을 붙여 넣으면 폐업한 곳에 도장을 찍습니다</label>
<textarea id="answer" rows="5" maxlength="20000" spellcheck="false" placeholder="ChatGPT나 네이버 AI의 답을 여기에 붙여 넣으세요"></textarea>
<div class="go"><button class="main" type="submit">폐업했는지 확인</button></div><p id="answer-status" role="status"></p><p class="hint">글은 기기 밖으로 나가지 않습니다. 전국 동물병원 인허가 기록 ${register.rows.length.toLocaleString('ko')}건과 맞춥니다.</p></form></div>
<div><div id="stamped" class="stamped">${stamped(sampleText, sampleJudged, sampleRegion.area)}</div><p id="sample" class="source">예시: ${esc(models[answers.sample.model].name)}의 답, <a href="${questionUrl(sampleRegion.question.slug)}">GenRank.com "${esc(sampleRegion.question.text)}"</a>, ${dayText(week)} 주.</p><p class="go"><button type="button" id="copy" hidden>확인한 결과 복사</button></p></div>
<section id="results" aria-labelledby="results-title" hidden><h2 id="results-title" tabindex="-1"></h2><p id="results-sum" class="sum"></p><ul id="rows" class="rows"></ul></section></section>
<section class="facts"><h2>AI는 병원을 ${said.toLocaleString('ko')}번 말했고, 전화번호는 ${withPhone}번 적었습니다</h2>
<p>${dayText(week)} 주에 ${regions.length}개 지역의 "동물병원 추천해 줘"에 AI ${models.length}곳이 쓴 답을 모두 세었습니다. ${mute.length ? `${esc(mute.join(', '))}의 답에는 전화번호가 한 번도 없었습니다. ` : ''}급할 때 이름만으로는 전화할 수 없어, 잠금화면에는 번호를 가장 크게 적습니다.</p>
<table class="bars"><caption>병원 이름 뒤에 전화번호까지 적은 비율</caption><tbody>${answers.phones.map(([n, p], i) => ({ name: models[i].name, n, p, rate: n ? p / n : 0 })).sort((a, b) => b.rate - a.rate).map((m) => `<tr><th scope="row">${esc(m.name)}</th><td><span style="width:${(m.rate * 100).toFixed(1)}%"></span></td><td>${Math.round(m.rate * 100)}%</td><td>${m.n}번 중 ${m.p}번</td></tr>`).join('')}</tbody></table>
<p class="source">AI의 답: <a href="${GENRANK}/c/${answers.category.key}">GenRank.com 동물병원 카테고리</a>, ${dayText(week)} 주. 답의 글에 적힌 번호만 세었고, 지도 카드처럼 글 밖에 따로 뜨는 번호는 셀 수 없었습니다. 비율은 이 사이트가 계산했습니다.</p>
<h2>AI의 답에 문 닫은 병원 ${closed.length}곳이 들어 있었습니다</h2>
<p>같은 답에 나온 이름 ${everyone.length.toLocaleString('ko')}개를 인허가 기록과 하나씩 맞췄습니다. ${esc(top.r.label)}의 ${esc(eun(top.name))} ${sayDate(top.j.row[CLOSED])}에 폐업했는데도 AI ${top.n.ai.length}곳이 답했습니다.</p>
<ul class="rows">${closed.slice(0, 3).map((x) => finding(x, root)).join('')}</ul>
<p><a class="more" href="found/">문 닫은 곳 ${closed.length}곳과 이름이 바뀐 곳 모두 보기</a></p></section>
<section><h2>이번 주에 달라진 점</h2><p>${dayText(week)} 주에 새로 나온 병원 이름은 ${freshNames}개이고, 그중 ${freshClosed.length}곳은 이미 폐업한 곳입니다${freshClosed.length ? `(${freshClosed.slice(0, 4).map((x) => `<a href="${root}h/${encodeURIComponent(x.n.slug)}/">${esc(x.r.label)} ${esc(x.name.replace(/\s*\(.*\)/, ''))}</a>`).join(', ')})` : ''}. 최근 30일 동안 전국에서 동물병원 ${month.opened}곳이 문을 열고 ${month.shut}곳이 닫았습니다. 다음 측정은 ${dayText(nextWeek)} 일요일입니다.</p>
<p class="source">AI의 답: <a href="${GENRANK}/c/${answers.category.key}">GenRank.com 동물병원 카테고리</a>, ${dayText(answers.previous)} 주와 ${dayText(week)} 주. 개업과 폐업: <a href="${register.url}">행정안전부 인허가 기록</a>.</p></section>
<section><h2>폐업한 병원이 답에 나온 지역</h2>${regionList(root, regions.filter((r) => r.judged.some((x) => ['closed', 'paused'].includes(x.j.state))))}<p><a class="more" href="r/">측정하는 지역 ${regions.length}곳 모두 보기</a></p></section>`,
});

// ---- 카테고리와 전국 질문
await page(CATEGORY, {
  og: 'category',
  title: `동물병원을 AI에게 묻는 질문 ${questions.length + regions.length}개 | 가기 전에`, description: `야간 응급, 고양이 전문, 슬개골 수술처럼 사람들이 AI에게 묻는 동물병원 질문과 그 답에 나온 병원의 영업 상태입니다. ${dayText(week)} 주 측정.`,
  body: (root) => `<h1>동물병원, 어떻게 물어보셨나요?</h1><p class="lead">질문을 고르면 AI ${models.length}곳이 답한 병원이 아직 영업 중인지 볼 수 있습니다.</p>
<ul class="asks">${[night, ...questions.filter((q) => q !== night)].map((q) => `<li><a href="${root}${esc(q.path)}">${esc(q.text)}</a>${askNote(q)}</li>`).join('')}</ul>
<h2>지역을 정해 물었을 때</h2>${regionList(root)}
<p class="source"><a href="${GENRANK}/c/${answers.category.key}">GenRank.com 동물병원 카테고리</a>, ${dayText(week)} 주 측정.</p>`,
});
for (const q of questions) {
  await page(q.path, {
    og: q.slug,
    title: `"${q.text}"에 AI가 답한 ${q.judged.length}곳 영업 확인 | 가기 전에`, description: `"${q.text}"에 AI가 답한 동물병원 ${q.judged.length}곳이 지금도 영업 중인지 인허가 기록과 맞췄습니다. ${summary(q.judged)} ${dayText(week)} 주 측정.`,
    body: (root) => `<p class="crumb"><a href="${root}${CATEGORY}">질문</a></p><h1>${esc(q.text)}</h1><p class="lead">AI ${q.asked}곳이 답한 이름 ${q.judged.length}개를 전국 기록에서 찾았습니다. ${summary(q.judged)} 같은 이름이 여러 도시에 있을 수 있으니 주소를 꼭 보세요.</p>${source(q)}
<ul class="rows">${q.judged.map((x) => resultRow(x.name, x.j, { region: '전국', root, week, ai: aiOf(x, q) })).join('')}</ul>`,
  });
}

// ---- 지역(질문)
await page('r/', {
  og: 'regions',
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
    og: r.slug,
    title: `${r.label} 동물병원, AI가 추천한 ${r.judged.length}곳 영업 확인 | 가기 전에`,
    description: `"${r.question.text}"에 AI ${r.asked}곳이 답한 동물병원 ${r.judged.length}곳을 인허가 기록과 맞췄습니다. ${summary(r.judged)} ${dayText(week)} 주 측정.`,
    body: (root) => `<div class="sign small"><p>${dayText(week)} 주</p><h1>${esc(r.label)} 동물병원</h1></div>
<p class="lead">"${esc(r.question.text)}"라고 물었을 때 <a href="${questionUrl(r.question.slug)}">AI ${r.asked}곳이 답한 이름 ${r.judged.length}개</a>를 확인했습니다. ${summary(r.judged)}</p>
<p class="go"><a class="button" href="${root}?r=${encodeURIComponent(`${r.area.sido}|${r.area.gu ? '' : r.area.sigungu}`)}">${esc(r.label)} 잠금화면 만들기</a><button type="button" id="share" hidden>이 결과 보내기</button></p>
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
  const state = { open: '영업 중', closed: '폐업', paused: '영업 안 함', renamed: '이름 바뀜', far: `${r.label}에는 없음`, similar: '이름 확인 필요', many: '같은 이름 여럿', unknown: '기록에서 못 찾음' }[x.j.state];
  await page(`h/${x.n.slug}/`, {
    og: r.slug,
    title: `${x.name}: ${state} (${r.label}) | 가기 전에`,
    description: `AI ${x.n.ai.length}곳이 ${r.label} 동물병원으로 답한 ${x.name}의 인허가 기록입니다. ${explain(x.name, x.j, r.label)}`,
    body: (root) => `<p class="crumb"><a href="${root}${r.label === '전국' ? CATEGORY : 'r/'}">${r.label === '전국' ? '질문' : '지역'}</a> / <a href="${root}${esc(r.path)}">${esc(r.label === '전국' ? r.text : r.label)}</a></p><h1>${esc(x.name)}</h1>
<ul class="rows big">${resultRow(x.name, x.j, { region: r.label, root, week, tag: 'h2' })}</ul>
${row ? `<h2>인허가 기록</h2><dl><dt>기록된 이름</dt><dd>${esc(row[NAME])}</dd><dt>인허가</dt><dd>${showDate(row[LICENSED])}</dd>${row[CLOSED] ? `<dt>폐업</dt><dd>${showDate(row[CLOSED])}</dd>` : ''}<dt>주소</dt><dd>${esc(row[ADDRESS])}</dd></dl>` : ''}
<h2>이 이름을 답한 AI</h2><p>${dayText(week)} 주에 "<a href="${questionUrl(r.question.slug)}">${esc(r.question.text)}</a>"라고 물었을 때 이 이름을 답한 AI는 ${x.n.ai.map((i) => `${esc(models[i].name)}`).join(', ')}입니다. 최근 4주 동안 모두 ${x.n.mentions}번 나왔습니다. <a href="${entityUrl(x.n.slug)}">GenRank.com에서 이 이름 보기</a></p>${(x.n.quotes ?? []).map(([i, q]) => `<blockquote>${esc(q.replace(/\s+([.,])/g, '$1'))}<cite>${esc(models[i].name)}의 답, ${dayText(week)} 주</cite></blockquote>`).join('')}
${others.length ? `<h2>가까운 영업 중 병원</h2><ul class="rows">${others.map((n) => nearRow(n)).join('')}</ul>` : ''}
${source(r)}`,
  });
}

// ---- 찾은 곳
await page('found/', { og: 'found', title: `AI의 답에 나온 폐업 동물병원 ${closed.length}곳 | 가기 전에`, description: `${dayText(week)} 주에 AI가 답했지만 인허가 기록에는 폐업한 동물병원 ${closed.length}곳과 이름이 바뀐 ${renamed.length}곳입니다. 폐업일과 지금 영업 중인 곳을 함께 적었습니다.`,
  body: (root) => `<h1>AI의 답에 나온 폐업 동물병원 ${closed.length}곳</h1><p class="lead">이름이 똑같고, 같은 지역에 영업 중인 비슷한 이름도 없을 때만 폐업으로 셌습니다. 새로 이전해 아직 기록에 오르지 않은 곳이 있을 수 있습니다.</p><p>폐업한 ${closed.length}곳 가운데 AI가 주소까지 적은 곳은 ${closed.filter((x) => x.n.roads.length).length}곳이고, 그중 ${closed.filter((x) => x.j.address).length}곳의 주소가 폐업 기록과 같았습니다. 나머지 ${closed.filter((x) => !x.n.roads.length).length}곳은 이름과 지역으로만 맞췄습니다. 영업 중으로 맞춘 곳도 주소로 다시 확인했습니다. AI가 주소까지 적은 영업 중 병원 ${addressed.length}곳 가운데 ${agreed}곳(${(agreed / addressed.length * 100).toFixed(1)}%)은 인허가 기록의 주소도 같았습니다. 나머지는 이전했거나 AI가 주소를 틀렸거나 다른 병원을 맞춘 경우입니다.</p><ul class="rows">${closed.map((x) => finding(x, root)).join('')}</ul>
<h2>이름이 바뀐 ${renamed.length}곳</h2><ul class="rows">${renamed.map((x) => finding(x, root)).join('')}</ul>
<h2>전국 질문에 나온 폐업 병원</h2>${nationClosed.length ? `<ul class="rows">${nationClosed.map((x) => finding(x, root)).join('')}</ul>` : `<p>지역을 정하지 않은 질문 ${questions.length}개의 답에는 폐업한 곳이 없었습니다.</p>`}
<h2>물어본 지역에 없는 ${far.length}곳</h2><p>같은 이름이 같은 시도의 다른 시군구에서만 영업 중입니다. 가까운 옆 동네일 수도 있으니 주소를 보고 정하세요.</p><ul class="rows">${far.map((x) => finding(x, root)).join('')}</ul>` });

// 없는 주소는 깊이를 알 수 없어 절대 주소로 연결한다.
await page('', { file: '404.html', root: SITE, title: '없는 주소입니다 | 가기 전에', description: '주소를 다시 확인하세요.', body: `<h1>없는 주소입니다</h1><p>AI의 답은 매주 바뀌어, 지난주에 있던 병원 화면이 사라졌을 수 있습니다.</p><p><a href="${SITE}">첫 화면에서 병원 이름으로 확인하기</a></p>` });

// ---- 공유할 때 보이는 그림. 여기서는 그릴 내용만 적고, tools/og.js가 PNG로 만든다.
const SIGN_BOX = [SIGN.x, SIGN.y, SIGN.w, SIGN.h];
await out('og/list.json', JSON.stringify([
  { name: 'home', title: '아픈 밤에 찾지 말고 잠금화면에 걸어 두세요', note: 'AI가 알려준 동물병원에서 문 닫은 곳을 뺐습니다', svg: signOf(sampleRegion, SIGN_BOX) },
  ...regions.map((r) => ({ name: r.slug, title: `${r.label}, 아픈 밤에 전화할 세 곳`, note: summary(r.judged), svg: signOf(r, SIGN_BOX) })),
  ...questions.map((q) => ({ name: q.slug, title: q.text, note: `AI가 답한 ${q.judged.length}곳. ${summary(q.judged)}`, svg: '' })),
  { name: 'category', title: '동물병원, AI에게 어떻게 물어보셨나요?', note: questions.slice(0, 4).map((q) => q.text).join(' / '), svg: '' },
  { name: 'regions', title: `AI가 답한 동물병원, ${regions.length}개 지역`, note: summary(everyone), svg: '' },
  { name: 'found', title: `AI의 답에 나온 폐업 동물병원 ${closed.length}곳`, note: closed.slice(0, 6).map((x) => `${x.r.label} ${x.name}`).join(', '), svg: '' },
]));

// ---- 브라우저가 읽는 자료
const shard = (i) => `register/${i}.json`;
await out('data/index.json', JSON.stringify({ week, asked: Math.max(...regions.map((r) => r.asked)), updated: register.updated, files: Object.fromEntries(sidos.map((s, i) => [s, shard(i)])),
  areas: areas.map(({ region, ...a }) => (region ? { ...a, url: questionUrl(region.question.slug), ask: region.question.text, page: region.path, diff: [region.names.filter((n) => n.fresh).length, region.dropped?.length ?? 0], named: namedOf(region) } : a)) }));
for (const [i, sido] of sidos.entries()) await out(`data/${shard(i)}`, JSON.stringify(bySido.get(sido)));

for (const file of ['match.js', 'view.js', 'lock.js', 'messages.js', 'app.js', 'style.css', 'icon.svg', 'og.png']) await cp(path.join(ROOT, 'src', file), path.join(DIST, file));
await cp(path.join(ROOT, 'demo'), path.join(DIST, 'demo'), { recursive: true });
await cp(path.join(ROOT, 'skills'), path.join(DIST, 'skills'), { recursive: true });
urls.push(`${SITE}demo/`);
await out('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((f) => `<url><loc>${f}</loc><lastmod>${answers.saved.slice(0, 10)}</lastmod></url>`).join('\n')}\n</urlset>\n`);
if (Date.now() - Date.parse(register.updated) > 30 * 864e5) console.log(`::warning::인허가 기록이 ${register.updated}에서 멈춰 있습니다. tools/register.js로 새 파일을 넣으세요.`);
console.log(`주소 확인 ${agreed}/${addressed.length}`);
console.log(`${urls.length}쪽. 이름 ${everyone.length}개: 폐업 ${closed.length}, 이름 바뀜 ${renamed.length}, 다른 지역 ${far.length}. 영업 중 ${liveAll.size}곳 중 ${namedAll.size}곳 언급.`);
