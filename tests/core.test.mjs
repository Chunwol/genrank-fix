import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRobots, crawlerAccess, readHtml, auditSite, compareAudits, gradeExam, mainCategory, matchQuestions, questionWords, surfacesWithCrawlers } from '../skills/genrank-fix/scripts/core.mjs';

const access = (text, bot, path) => crawlerAccess(parseRobots(text), bot, path).state;
const good = `<!doctype html><html lang="ko"><head><title>달빛커피 | 성수동 로스터리</title><meta name="description" content="성수동 로스터리">
<link rel="canonical" href="https://a.example/"><script type="application/ld+json">{"@type":"CafeOrCoffeeShop","name":"x"}</script>
<script type="application/ld+json">{"@graph":[{"@type":["Organization"],"name":"달빛커피"}]}</script></head><body><h1>달빛 커피</h1><p>${'원두를 매일 볶습니다. '.repeat(20)}</p></body></html>`;
const audit = (html, extra = {}) => auditSite({ robots: { found: true, text: 'User-agent: *\nAllow: /\nSitemap: https://a.example/sitemap.xml' }, sitemap: true, pages: [{ path: 'index.html', html, isHome: true }], ...extra });
const ids = (r) => r.findings.map((f) => f.id);

test('robots: 이름이 맞는 그룹이 * 그룹보다 우선한다', () => {
  const t = 'User-agent: *\nDisallow: /\n\nUser-agent: Googlebot\nAllow: /';
  assert.equal(access(t, 'Googlebot'), 'open');
  assert.equal(access(t, 'PerplexityBot'), 'closed');
});
test('robots: 연속된 User-agent는 한 그룹이고 빈 Disallow는 허용이다', () => {
  assert.equal(access('User-agent: A\nUser-agent: Yeti\nDisallow: /', 'yeti'), 'closed');
  assert.equal(access('User-agent: *\nDisallow:', 'Yeti'), 'open');
});
test('robots: 긴 규칙이 이기고 길이가 같으면 허용한다', () => {
  assert.equal(access('User-agent: *\nDisallow: /\nAllow: /$', 'Yeti'), 'partial');
  assert.equal(access('User-agent: *\nDisallow: /\nAllow: /', 'Yeti'), 'partial');
  assert.equal(access('User-agent: *\nDisallow: /admin', 'Yeti'), 'partial');
  assert.equal(access('User-agent: *\nDisallow: /*.pdf$', 'Yeti', '/a.pdf'), 'closed');
  assert.equal(access('User-agent: *\nDisallow: /*', 'Yeti'), 'closed');
});
test('robots: 비었거나 주석·BOM·CR이 있어도 읽는다', () => {
  assert.equal(access('', 'Yeti'), 'open');
  assert.equal(access('\uFEFFUser-agent: * # all\r\nDisallow: / # no\r\n', 'Yeti'), 'closed');
});
test('html: 주석과 스크립트 안의 글은 본문이 아니다', () => {
  const r = readHtml('<title>A &amp; B</title><!-- <h1>숨김</h1> --><body><script>var a="<h1>x</h1>"</script><p>보임</p></body>');
  assert.equal(r.title, 'A & B');
  assert.deepEqual(r.headings, []);
  assert.equal(r.text, '보임');
});
test('잘 만든 페이지는 지적이 없다', () => assert.deepEqual(ids(audit(good, { brand: '달빛커피' })), []));
test('빈 SPA와 기본 제목을 찾는다', () => {
  const found = ids(audit('<html><head><title>Vite App</title></head><body><div id="root"></div><script src="/a.js"></script></body></html>', { brand: '달빛커피' }));
  for (const id of ['empty-without-js', 'title', 'description', 'h1', 'lang', 'canonical', 'jsonld-identity', 'brand-missing']) assert.ok(found.includes(id), id);
});
test('noindex, nosnippet, 깨진 JSON-LD의 줄 번호를 알려 준다', () => {
  const r = audit(good.replace('<title>', '\n<meta content="NOINDEX, nosnippet" name="robots">\n<title>').replace('{"@type"', '{@type"'));
  assert.equal(r.findings.find((f) => f.id === 'noindex').line, 2);
  assert.ok(ids(r).includes('nosnippet'));
  assert.ok(ids(r).includes('jsonld-invalid'));
});
test('학습용 크롤러 차단은 문제가 아니라 참고로 둔다', () => {
  const r = audit(good, { robots: { found: true, text: 'User-agent: GPTBot\nDisallow: /\nSitemap: x' } });
  assert.deepEqual(r.findings.map((f) => f.severity), ['info']);
});
test('비교: 고침, 남음, 새로 생김을 나눈다', () => {
  const before = audit(good.replace(' lang="ko"', '').replace(/<h1>.*<\/h1>/, ''));
  const after = audit(good.replace(' lang="ko"', '').replace(/<link[^>]*>/, ''));
  const d = compareAudits(before, after);
  assert.deepEqual([ids({ findings: d.fixed }), ids({ findings: d.remaining }), ids({ findings: d.added })], [['h1'], ['lang'], ['canonical']]);
});
test('짧아도 본문이 있으면 빈 페이지로 보지 않고, 꼬리말만 있는 앱 껍데기는 잡는다', () => {
  const page = (body) => ids(audit(`<html lang="ko"><title>달빛커피</title><body>${body}<script src="/a.js"></script></body></html>`));
  const words = '매일 아침 원두를 볶습니다. 성수동에서 아침 일곱 시에 문을 열고 저녁 여덟 시에 닫습니다.';
  assert.ok(!page(`<p>${words}</p>`).includes('empty-without-js'));
  assert.ok(page(`<div id="root"></div><footer>${words}</footer>`).includes('empty-without-js'));
  assert.ok(!page(`<div id="root"><p>${words}</p></div>`).includes('empty-without-js'));
});
test('질문에서 뜻이 있는 낱말만 남긴다', () => {
  assert.deepEqual(questionWords('선물하기 좋은 빵집은 어디야?'), ['선물', '빵집']);
  assert.deepEqual(questionWords('아침 일찍 여는 빵집 알려줘'), ['아침', '빵집']);
  assert.deepEqual(questionWords('강남에서 임플란트 잘하는 치과 추천해줘'), ['강남', '임플란트', '치과']);
});
test('질문의 말이 사이트에 있는지 띄어쓰기를 무시하고 찾는다', () => {
  const [q] = matchQuestions([{ text: '우리밀 쓰는 빵집 추천해줘' }], ['<body>우리 밀로 만든 빵</body>']);
  assert.ok(q.found.includes('우리밀') && q.missing.includes('빵집'));
});
test('AI 이름을 그 회사의 검색 크롤러와 잇는다', () => {
  const r = surfacesWithCrawlers({ questions: [{ models: [{ name: 'ChatGPT', mentions: 0, trials: 4 }] }, { models: [{ name: 'ChatGPT', mentions: 1, trials: 4 }] }] }, { 'OAI-SearchBot': { state: 'closed' } });
  assert.deepEqual(r, [{ name: 'ChatGPT', mentions: 1, trials: 8, bot: 'OAI-SearchBot', access: 'closed' }]);
});
test('자동으로 고칠 문제에는 모두 고치는 법과 예시가 있다', () => {
  const r = auditSite({ robots: { found: true, text: 'User-agent: *\nDisallow: /' }, sitemap: false, brand: 'x', pages: [{ path: 'i', isHome: true, html: '<meta name=robots content="noindex,nosnippet"><script src=a></script><script type="application/ld+json">{</script>' }] });
  for (const f of r.findings.filter((x) => x.severity !== 'info')) assert.ok(f.how && f.example, f.id);
});

const A = '강아지 두 마리까지 함께 묵을 수 있습니다.';
const site = (html, robots = '') => ({ robots: { found: true, text: robots }, pages: [{ path: 'index.html', route: '/', html }] });
const exam = (...answers) => ({ questions: answers.map((answer, i) => ({ slug: `q${i}`, text: 'x', answer })) });
test('시험: 답이 읽히면 맞고, 띄어쓰기나 태그가 바뀌어도 맞다', () => {
  const r = gradeExam(exam({ quote: A }, { skip: '안 함' }, null), site('<body><p>강아지 <b>두마리</b>까지 함께 묵을 수 있습니다.</p></body>'));
  assert.deepEqual([r.right, r.total, r.passed], [1, 2, true]);
  assert.deepEqual(r.questions.map((q) => q.state), ['right', 'skip', 'blank']);
});
test('시험: 답을 이미지로 바꾸거나 스크립트에만 두면 틀린다', () => {
  for (const html of [`<img alt="${A}">`, `<script>"${A}"</script>`]) assert.equal(gradeExam(exam({ quote: A }), site(html)).questions[0].state, 'lost');
});
test('시험: noindex와 크롤러 차단을 구분하고, 허용한 차단은 실패로 보지 않는다', () => {
  assert.equal(gradeExam(exam({ quote: A }), site(`<meta name="robots" content="noindex"><p>${A}</p>`)).questions[0].state, 'hidden');
  const blocked = site(`<p>${A}</p>`, 'User-agent: PerplexityBot\nDisallow: /');
  const r = gradeExam(exam({ quote: A }), blocked);
  assert.equal(r.passed, false);
  assert.equal(r.students.find((s) => s.token === 'PerplexityBot').right, 0);
  const both = gradeExam(exam({ quote: A }), site(`<meta name="robots" content="noindex"><p>${A}</p>`, 'User-agent: PerplexityBot\nDisallow: /'));
  assert.equal(both.problems.length, 2);
  assert.equal(gradeExam({ ...exam({ quote: A }), absent: ['PerplexityBot'] }, blocked).passed, true);
});
test('시험: 답이 하나도 없으면 통과가 아니다', () => {
  assert.equal(gradeExam(exam(null, { skip: 'x' }), site('<p>글</p>')).passed, false);
});
test('최상위 분야 대신 구체적인 분야를 고른다', () => {
  assert.equal(mainCategory([{ key: 'services', level: 0, mentions_4w: 30 }, { key: 'cafes', level: 1, mentions_4w: 29 }, { key: 'x', level: 2, mentions_4w: 1 }]).key, 'cafes');
});

test('robots: *와 $를 순서대로 맞춘다', () => {
  const at = (rule, path) => access(`User-agent: *\nDisallow: ${rule}`, 'Yeti', path);
  for (const [rule, path, state] of [['/a*b*c', '/aXbYcZ', 'closed'], ['/a*b*c', '/acb', 'partial'], ['/a$', '/a', 'closed'], ['/a$', '/ab', 'partial'],
    ['/a*a$', '/a', 'partial'], ['/a*a$', '/aba', 'closed'], ['/*$', '/x', 'closed'], ['*.php', '/a.php?x', 'closed'], ['/a.b', '/axb', 'partial']]) assert.equal(at(rule, path), state, `${rule} ${path}`);
});
test('일부러 만든 규칙과 깨진 HTML에도 멈추지 않는다', () => {
  const started = performance.now();
  access(`User-agent: *\nDisallow: /${'*a'.repeat(30)}*b`, 'Yeti', `/${'a'.repeat(2000)}`);
  for (const piece of ['<', '<!--', '<script', '<script>', '<meta ', '<meta a="', '<meta>\n', '<title>', '<h1>', '<head>', '<noscript>', '<svg>', '<p ', '<<p>', '<div id=root ', '<div id=root>']) {
    readHtml(`<html><body>${piece.repeat(200000 / piece.length)}<script></script>`);
  }
  assert.ok(performance.now() - started < 8000);
});
