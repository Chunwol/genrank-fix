import { SEARCH_BOTS, TRAINING_BOTS, candidateSentences, countFindings, gradeExam, readHtml } from '../skills/genrank-fix/scripts/core.mjs';
import { fix, inspect } from './fixes.js';

const SAMPLE = {
  robots: `User-agent: *
Disallow: /admin

# 예전에 "AI 봇 차단" 글을 보고 붙여 넣음
User-agent: OAI-SearchBot
User-agent: PerplexityBot
User-agent: Claude-SearchBot
Disallow: /

User-agent: GPTBot
Disallow: /
`,
  html: `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <title>홈</title>
  <meta name="robots" content="noindex">
</head>
<body>
  <img src="/logo.png">
  <h1>숲속 마당이 있는 독채 펜션</h1>
  <p>강아지와 함께 묵을 수 있고, 10kg 이하 두 마리까지 받습니다.</p>
  <p>객실마다 온수 수영장이 따로 있어 둘이서만 쓸 수 있습니다.</p>
  <script src="/app.js"></script>
</body>
</html>
`,
  sitemap: '',
  brand: '예시펜션',
  about: '숲속 마당이 있는 독채 펜션',
  url: 'https://pension.example/',
};
const FIELDS = Object.keys(SAMPLE);
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => { const node = Object.assign(document.createElement(tag), props); node.append(...children); return node; };
const STATE = { open: '열림', partial: '열림', closed: '막힘' };
// 예시 펜션이 적어 둔 답. 호텔 질문은 하지 않는 일이라 "해당 없음"으로 둔다.
const SAMPLE_ANSWERS = [
  [/애견/, { quote: '강아지와 함께 묵을 수 있고, 10kg 이하 두 마리까지 받습니다.' }],
  [/풀빌라/, { quote: '객실마다 온수 수영장이 따로 있어 둘이서만 쓸 수 있습니다.' }],
  [/호캉스|비즈니스/, { skip: '호텔이 아님' }],
];
let exams = [];
let answers = new Map();
let done = [];
let mine = false;
let guessed = new Set();
const openHelp = new Set();
let notes = new Map();

const read = () => Object.fromEntries(FIELDS.map((id) => [id, $(id).value]));
const write = (state) => FIELDS.forEach((id) => { if ($(id).value !== state[id]) $(id).value = state[id]; });

function render() {
  const result = inspect(read());
  const count = countFindings(result);
  const problems = result.findings.filter((f) => f.severity !== 'info');
  $('summary').textContent = problems.length ? `고칠 곳 ${problems.length}개, 급한 것 ${count.high}개` : '고칠 곳이 없습니다';
  $('fix-all').disabled = !problems.length;
  $('bench-count').textContent = $('summary').textContent;
  $('findings').replaceChildren(...result.findings.map((f) => {
    const button = el('button', { type: 'button', textContent: '고치기' });
    button.setAttribute('aria-label', `고치기: ${f.title}`);
    button.addEventListener('click', () => { repair([f]); $('summary').scrollIntoView({ block: 'nearest' }); $('fix-all').disabled ? $('reset').focus() : $('fix-all').focus(); });
    const words = el('div', {}, el('strong', { textContent: f.title }), el('p', { textContent: `${f.file}${f.line ? ` ${f.line}번째 줄` : ''}. ${f.why}` }));
    if (f.example) {
      const help = el('details', { open: openHelp.has(f.key) }, el('summary', { textContent: '고치는 법' }), el('p', { textContent: f.how }), el('pre', { textContent: f.example }));
      help.addEventListener('toggle', () => (help.open ? openHelp.add(f.key) : openHelp.delete(f.key)));
      words.append(help);
    }
    if (notes.has(f.key)) words.append(el('p', { textContent: notes.get(f.key) }));
    return el('li', { className: f.severity }, el('div', { className: 'row' }, words, ...(f.severity === 'info' ? [] : [button])));
  }));
  $('fixed-box').hidden = !done.length;
  $('fixed-title').textContent = `고친 곳 ${done.length}개와 바뀐 코드`;
  $('fixed').replaceChildren(...done.map((d) => el('li', {}, el('strong', { textContent: d.title }), el('pre', { textContent: d.changed.join('\n') || '해당 줄을 지웠습니다.' }))));
  $('crawlers').replaceChildren(...[...SEARCH_BOTS, ...TRAINING_BOTS].map((bot) => {
    const { state } = result.crawlers[bot.token];
    return el('li', { className: state === 'closed' ? 'closed' : 'open' }, el('span', { textContent: bot.label }), el('b', { textContent: STATE[state] }));
  }));
  const [page] = result.pages;
  $('reading').textContent = [page.title, page.text].filter(Boolean).join('. ') || '가져갈 글이 없습니다.';
  drawExam();
}

const siteNow = () => ({ robots: { found: Boolean($('robots').value.trim()), text: $('robots').value }, pages: [{ path: 'index.html', route: '/', html: $('html').value }] });
const examNow = () => {
  const { label, ...exam } = exams[$('trade').value || 0];
  return { version: 1, ...exam, from: { category: label }, pages: [], absent: [], questions: exam.questions.map((q) => ({ ...q, answer: answers.get(q.slug) ?? null })) };
};
const useSampleAnswers = () => { answers = new Map(exams.flatMap((e) => (e.label === '펜션' ? e.questions : [])).map((q) => [q.slug, SAMPLE_ANSWERS.find(([re]) => re.test(q.text))?.[1] ?? null])); };

/** 내 사이트를 넣었을 때 질문의 말이 들어 있는 문장을 답 후보로 고른다. 맞는지는 사람이 정한다. */
function suggest() {
  for (const q of exams[$('trade').value || 0].questions) {
    if (answers.has(q.slug)) continue;
    const [quote] = candidateSentences(q.text, [$('html').value], 1);
    answers.set(q.slug, quote ? { quote } : null);
    if (quote) guessed.add(q.slug);
  }
}

function drawExam() {
  if (!exams.length) return;
  const exam = examNow();
  const result = gradeExam(exam, siteNow());
  const sentences = readHtml($('html').value).sentences.filter((s) => s.replace(/\s/g, '').length >= 8);
  const NOTE = { right: '사이트에서 읽힙니다.', lost: '이 문장이 사이트에서 사라졌습니다.', hidden: '문장은 있지만 noindex 때문에 검색에서 빠집니다.', blank: '아직 답이 없습니다.', skip: '채점에서 뺍니다.', short: '답이 너무 짧습니다.' };
  $('exam-info').textContent = `${exam.category.name}. ${exam.week} 주에 AI 6곳이 답한 결과입니다. 출처: GenRank.com`;
  $('mark').textContent = `${result.right} / ${result.total}`;
  $('questions').replaceChildren(...result.questions.map((q, i) => {
    const { slug, named } = exam.questions[i];
    const select = el('select', { id: `answer-${i}` }, el('option', { value: 'blank', textContent: '답 없음' }), el('option', { value: 'skip', textContent: '우리와 상관없는 질문' }));
    const list = q.quote && !sentences.includes(q.quote) ? [q.quote, ...sentences] : sentences;
    list.forEach((text) => select.append(el('option', { value: `=${text}`, textContent: text })));
    select.value = q.quote ? `=${q.quote}` : q.state;
    select.addEventListener('change', () => {
      guessed.delete(slug);
      answers.set(slug, select.value === 'skip' ? { skip: '해당 없음' } : select.value === 'blank' ? null : { quote: select.value.slice(1) });
      drawExam();
      $(`answer-${i}`).focus();
    });
    return el('li', { className: q.state },
      el('h4', { textContent: q.text }),
      el('p', { textContent: named.length ? `지금 AI가 많이 답하는 이름 (${named[0].trials}번 물었을 때)` : '지금 AI가 여러 번 답한 이름이 없습니다.' }),
      el('ul', { className: 'names' }, ...named.map((n) => {
        const bar = el('i'); bar.style.setProperty('--share', n.mentions / n.trials);
        return el('li', {}, el('span', { textContent: n.name }), bar, el('b', { textContent: `${n.mentions}번` }));
      })),
      el('label', { htmlFor: select.id, textContent: '우리 사이트의 답' }), select,
      el('p', { className: 'state', textContent: guessed.has(slug) && q.state === 'right' ? '질문의 말이 들어 있어 고른 문장입니다. 답이 맞는지 확인하세요.' : NOTE[q.state] }));
  }));
  $('students').replaceChildren(...result.students.map((s) => el('li', { className: s.right < s.total || !s.total ? 'closed' : 'open' }, el('span', { textContent: s.label }), el('b', { textContent: `${s.right} / ${s.total}` }))));
  $('verdict').className = `verdict ${result.passed ? 'pass' : 'fail'}`;
  $('verdict').replaceChildren(el('strong', { textContent: result.passed ? '배포 전 검사 통과' : '배포 전 검사 실패' }),
    !sentences.length ? el('p', { textContent: '이 소스에는 크롤러가 읽을 글이 없습니다. 자바스크립트로 화면을 그리는 사이트라면 글이 든 HTML을 서버에서 내보내야 합니다.' })
      : result.passed ? el('p', { textContent: '적어 둔 답이 모두 읽힙니다.' }) : el('ul', {}, ...result.problems.map((p) => el('li', { textContent: p }))));
  $('redesign').disabled = !result.questions.some((q) => q.quote && $('html').value.includes(q.quote));
  const state = read();
  $('exam-fix').disabled = !inspect(state).findings.some((f) => f.severity !== 'info' && fix(state, f).state);
}

function redesign() {
  let html = $('html').value;
  for (const { answer } of examNow().questions) if (answer?.quote) html = html.replace(answer.quote, () => '<img src="/banner.jpg">');
  $('html').value = html;
  notes = new Map();
  render();
}

function saveExam() {
  const link = el('a', { href: URL.createObjectURL(new Blob([`${JSON.stringify(examNow(), null, 2)}\n`], { type: 'application/json' })), download: 'genrank.exam.json' });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function repair(findings) {
  let state = read();
  notes = new Map();
  for (const f of findings) {
    // 앞의 수정으로 줄 번호가 바뀌거나 함께 해결됐을 수 있어 매번 다시 찾는다.
    const current = inspect(state).findings.find((x) => x.key === f.key);
    if (!current) { done.push({ title: f.title, changed: ['앞의 수정으로 함께 해결됐습니다.'] }); continue; }
    const out = fix(state, current);
    if (out.state) { state = out.state; done.push({ title: f.title, changed: out.changed }); } else notes.set(f.key, out.reason);
  }
  write(state);
  render();
}

function repairAll() {
  // 사이트맵을 만들면 robots.txt에 적을 일이 새로 생기므로 더 고칠 것이 없을 때까지 돈다.
  const failed = new Map();
  for (let pass = 0; pass < 4; pass += 1) {
    const left = inspect(read()).findings.filter((f) => f.severity !== 'info' && !failed.has(f.key));
    if (!left.length) break;
    repair(left);
    for (const [key, reason] of notes) failed.set(key, reason);
  }
  notes = failed;
  render();
  $('fixed-box').open = true;
}

// 원고지 제목. 9칸씩 두 줄이다.
const cells = (text, className = '') => [...text].map((c) => el('span', { textContent: c, className }));
$('manuscript').append(...cells('AI가 받는 질문우리 사이트 '), ...cells('몇점', 'added'));

for (const pre of document.querySelectorAll('.install pre')) {
  const button = el('button', { type: 'button', textContent: '복사' });
  button.setAttribute('aria-label', `복사: ${pre.textContent}`);
  button.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(pre.textContent); button.textContent = '복사됨'; } catch {
      getSelection().selectAllChildren(pre);
      button.textContent = '선택됨';
    }
    setTimeout(() => { button.textContent = '복사'; }, 1500);
  });
  const box = el('div', { className: 'command' });
  pre.replaceWith(box);
  box.append(pre, button);
}

FIELDS.forEach((id) => $(id).addEventListener('input', () => { notes = new Map(); render(); }));
$('fix-all').addEventListener('click', () => { repairAll(); if ($('fix-all').disabled) $('reset').focus(); });
$('exam-fix').addEventListener('click', () => { repairAll(); if ($('exam-fix').disabled) $('exam-reset').focus(); });
const showMine = (open) => { $('mine').hidden = !open; $('mine-open').setAttribute('aria-expanded', open); $(open ? 'mine-html' : 'mine-open').focus(); };
const setMine = (on) => { mine = on; guessed = new Set(); answers = new Map(); $('bench-info').textContent = on ? '붙여 넣은 내 사이트입니다. 고치기 단추는 이 화면의 코드만 바꿉니다. 마음에 들면 복사해 가세요.' : '가상의 펜션 사이트입니다. 여기서 코드를 고치면 위 시험도 바로 다시 채점합니다.'; };
$('mine-open').addEventListener('click', () => showMine($('mine').hidden));
$('mine-close').addEventListener('click', () => showMine(false));
$('mine').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!exams.length) return;
  setMine(true);
  done = [];
  notes = new Map();
  write({ robots: $('mine-robots').value, html: $('mine-html').value, sitemap: '', brand: '', about: '', url: '' });
  suggest();
  showMine(false);
  render();
  $('questions').scrollIntoView({ block: 'center' });
});
const reset = () => { setMine(false); done = []; notes = new Map(); $('fixed-box').open = false; if (exams.length) { $('trade').value = 0; useSampleAnswers(); } write(SAMPLE); render(); };
$('reset').addEventListener('click', reset);
$('exam-reset').addEventListener('click', reset);
$('redesign').addEventListener('click', () => { redesign(); $('exam-reset').focus(); });
$('save-exam').addEventListener('click', saveExam);
$('trade').addEventListener('change', () => { if (mine) suggest(); drawExam(); });
write(SAMPLE);
render();
fetch('demo/exams.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((data) => {
  exams = data;
  $('trade').replaceChildren(...exams.map((e, i) => el('option', { value: i, textContent: e.label })));
  useSampleAnswers();
  drawExam();
}).catch(() => { $('exam-info').textContent = '시험 문제를 불러오지 못했습니다. 페이지를 새로 고치세요.'; });
