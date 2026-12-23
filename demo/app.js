import { SEARCH_BOTS, TRAINING_BOTS, countFindings, matchQuestions } from '../skills/genrank-fix/scripts/core.mjs';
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
  <h1>매일 아침 굽는 우리밀 빵</h1>
  <p>새벽 다섯 시에 반죽을 시작해 아침 일곱 시에 문을 엽니다.</p>
  <p>단팥빵과 식빵은 우리밀로 만들고, 선물 상자는 하루 전에 주문을 받습니다.</p>
  <script src="/app.js"></script>
</body>
</html>
`,
  sitemap: '',
  brand: '예시빵집',
  about: '우리밀 빵을 매일 아침 굽는 동네 빵집',
  url: 'https://bakery.example/',
};
const FIELDS = Object.keys(SAMPLE);
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => { const node = Object.assign(document.createElement(tag), props); node.append(...children); return node; };
const STATE = { open: '열림', partial: '열림', closed: '막힘' };
let done = [];
let drawAnswers = () => {};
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
  drawAnswers();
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
  if ($('fix-all').disabled) $('reset').focus();
}

function showAnswers({ sample, reports }) {
  const draw = (r) => {
    const names = [...new Set(r.questions.flatMap((q) => q.models.map((m) => m.name)))];
    const rank = r.ranks[0];
    const head = el('tr', {}, el('th', { textContent: 'AI에게 한 질문', scope: 'col' }), ...names.map((n) => el('th', { textContent: n, scope: 'col' })), el('th', { textContent: '내 첫 화면에 없는 말', scope: 'col' }));
    const words = matchQuestions(r.questions, [$('html').value]);
    $('answers').replaceChildren(
      el('caption', { textContent: `${r.entity.name}${rank ? `: ${rank.name} ${rank.total}개 중 ${rank.rank}위` : ''}. 칸은 "언급된 횟수 / 측정한 횟수"입니다.${sample ? '' : ' 출처: GenRank.com'}` }),
      el('thead', {}, head),
      el('tbody', {}, ...r.questions.map((q, i) => el('tr', {}, el('th', { textContent: q.text, scope: 'row' }), ...names.map((n) => {
        const m = q.models.find((x) => x.name === n);
        return el('td', { textContent: m ? `${m.mentions} / ${m.trials}` : '측정 안 함', className: m && !m.mentions ? 'zero' : '' });
      }), el('td', { textContent: words[i].missing.join(', ') || '없음', className: words[i].missing.length ? 'zero' : 'ok' })))));
    $('places').textContent = r.citedElsewhere.length ? `같은 업종의 답에 인용됐지만 이 브랜드의 주요 출처에는 없는 곳: ${r.citedElsewhere.slice(0, 5).map((d) => `${d.domain} (${d.responses}개 답변)`).join(', ')}` : '';
  };
  $('data-note').textContent = sample ? '아래 숫자는 화면을 설명하려고 만든 가상 데이터입니다. 실제 순위가 아닙니다.' : `GenRank.com에서 ${reports[0].generatedAt?.slice(0, 10) ?? ''} 기준으로 받아 둔 실제 데이터입니다.`;
  if (reports.length > 1) {
    $('pick').replaceChildren(...reports.map((r, i) => el('option', { value: i, textContent: r.entity.name })));
    $('pick').hidden = $('pick-label').hidden = false;
    $('pick').addEventListener('change', () => drawAnswers());
  }
  drawAnswers = () => draw(reports[$('pick').value || 0]);
  drawAnswers();
}

// 원고지 제목: "못"을 지우고 "잘"로 고쳐 쓴 교정지. 9칸씩 두 줄이다.
const cells = (text, className = '') => [...text].map((c) => el('span', { textContent: c, className }));
$('manuscript').append(...cells('AI가 '), ...cells('못', 'struck'), ...cells('잘', 'added'), ...cells(' 읽'), ...cells('게고칩니다.    '));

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
$('fix-all').addEventListener('click', repairAll);
$('reset').addEventListener('click', () => { done = []; notes = new Map(); $('fixed-box').open = false; write(SAMPLE); render(); });
write(SAMPLE);
render();
fetch('demo/snapshot.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(showAnswers)
  .catch(() => { $('data-note').textContent = '예시 데이터를 불러오지 못했습니다. 페이지를 새로 고치세요.'; });
