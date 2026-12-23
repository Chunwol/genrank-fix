// 점검 엔진. Node CLI와 체험 웹페이지가 이 파일을 그대로 함께 쓴다.
// 외부 의존성이 없고, 파일·네트워크에 접근하지 않는 순수 함수만 둔다.

/** AI 답변이나 검색에 쓰이는 크롤러. 막혀 있으면 문제로 본다. */
export const SEARCH_BOTS = [
  { token: 'OAI-SearchBot', label: 'ChatGPT 검색' },
  { token: 'Claude-SearchBot', label: 'Claude 검색' },
  { token: 'PerplexityBot', label: 'Perplexity' },
  { token: 'Googlebot', label: 'Google 검색' },
  { token: 'Bingbot', label: 'Bing 검색' },
  { token: 'Yeti', label: '네이버 검색' },
];

/** 학습용 크롤러. 막을지는 운영자의 선택이므로 알리기만 한다. */
export const TRAINING_BOTS = [
  { token: 'GPTBot', label: 'OpenAI 학습' },
  { token: 'ClaudeBot', label: 'Anthropic 학습' },
  { token: 'Google-Extended', label: 'Gemini 학습·그라운딩' },
];

export const SEVERITY_ORDER = { high: 0, medium: 1, low: 2, info: 3 };

export function parseRobots(text) {
  const groups = [];
  const sitemaps = [];
  let current = null;
  let readingAgents = false;
  String(text ?? '').replace(/^\uFEFF/, '').split(/\r\n|\r|\n/).forEach((raw, index) => {
    const line = raw.replace(/#.*$/, '').trim();
    const colon = line.indexOf(':');
    if (colon < 0) return;
    const field = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (field === 'user-agent') {
      if (!readingAgents) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      readingAgents = true;
    } else if (field === 'allow' || field === 'disallow') {
      readingAgents = false;
      if (current && value) current.rules.push({ allow: field === 'allow', path: value, line: index + 1 });
    } else if (field === 'sitemap') {
      sitemaps.push(value);
    }
  });
  return { groups, sitemaps };
}

// 정규식으로 바꾸면 *가 많은 규칙에서 끝나지 않을 수 있어 조각을 앞에서부터 찾는다.
function ruleMatches(pattern, path) {
  const anchored = pattern.endsWith('$');
  const parts = (anchored ? pattern.slice(0, -1) : pattern).split('*');
  if (anchored && parts.length === 1) return path === parts[0];
  if (!path.startsWith(parts[0])) return false;
  let at = parts[0].length;
  const last = anchored ? parts.pop() : null;
  for (const part of parts.slice(1)) {
    const found = path.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  return last === null || (path.length - last.length >= at && path.endsWith(last));
}

/** RFC 9309: 이름이 맞는 그룹을 모두 합치고, 없으면 * 그룹을 쓴다. 가장 긴 규칙이 이긴다. */
export function crawlerAccess(robots, token, path = '/') {
  const name = token.toLowerCase();
  let groups = robots.groups.filter((g) => g.agents.includes(name));
  const specific = groups.length > 0;
  if (!specific) groups = robots.groups.filter((g) => g.agents.includes('*'));
  const rules = groups.flatMap((g) => g.rules);
  let winner = null;
  for (const rule of rules) {
    if (!ruleMatches(rule.path, path)) continue;
    if (!winner || rule.path.length > winner.path.length
      || (rule.path.length === winner.path.length && rule.allow)) winner = rule;
  }
  if (winner && !winner.allow) return { state: 'closed', line: winner.line, specific };
  return { state: rules.some((r) => !r.allow) ? 'partial' : 'open', line: null, specific };
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decode(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code) => {
    if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? whole;
    const point = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : whole;
  });
}

function attributes(tag) {
  const out = {};
  const body = tag.replace(/^<\/?[a-z0-9-]+/i, '').replace(/\/?>$/, '');
  for (const m of body.matchAll(/([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
    out[m[1].toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return out;
}

const blank = (s) => s.replace(/[^\n]/g, ' ');
const lineAt = (text, index) => text.slice(0, index).split('\n').length;

// 아래 함수는 닫히지 않은 태그가 아무리 많아도 글을 한 번만 훑는다.
/** 마지막 > 뒤에 남은 <는 태그가 될 수 없다. 길이는 그대로 둔다. */
function dropOpenTail(s) {
  const end = s.lastIndexOf('>') + 1;
  return s.slice(0, end) + s.slice(end).replace(/</g, ' ');
}

function* elements(html, names) {
  const open = new RegExp(`<(${names})\\b[^>]*>`, 'gi');
  const closers = new Map();
  for (let m = open.exec(html); m; m = open.exec(html)) {
    const name = m[1].toLowerCase();
    if (!closers.has(name)) closers.set(name, new RegExp(`</${name}\\s*>`, 'gi'));
    const close = closers.get(name);
    if (!close) continue;
    const from = open.lastIndex;
    close.lastIndex = from;
    const end = close.exec(html);
    if (!end) { closers.set(name, null); continue; }
    yield { tag: m[0], inner: html.slice(from, end.index), start: m.index, end: close.lastIndex };
    open.lastIndex = close.lastIndex;
  }
}

function replaceElements(html, names, to) {
  let out = '';
  let at = 0;
  for (const e of elements(html, names)) {
    out += html.slice(at, e.start) + to(html.slice(e.start, e.end));
    at = e.end;
  }
  return dropOpenTail(out + html.slice(at));
}

function replaceBetween(html, open, close, to) {
  let out = '';
  let at = 0;
  for (let start = html.indexOf(open); start >= 0; start = html.indexOf(open, at)) {
    const end = html.indexOf(close, start + open.length);
    if (end < 0) break;
    out += html.slice(at, start) + to(html.slice(start, end + close.length));
    at = end + close.length;
  }
  return out + html.slice(at);
}

/** 앞에서 뒤로만 물어보는 줄 번호. */
function lineCounter(text) {
  let at = 0;
  let line = 1;
  return (index) => {
    for (let n = text.indexOf('\n', at); n >= 0 && n < index; n = text.indexOf('\n', at)) { line += 1; at = n + 1; }
    return line;
  };
}

const EMPTY_ROOT = /^(?:root|app|__next|__nuxt)\b/i;
function hasEmptyRoot(body) {
  const close = /\s*<\/div\s*>/iy;
  for (const m of body.matchAll(/<div\b[^>]*>/gi)) {
    if (!EMPTY_ROOT.test(attributes(m[0]).id ?? '')) continue;
    close.lastIndex = m.index + m[0].length;
    if (close.test(body)) return true;
  }
  return false;
}

/** 자바스크립트를 실행하지 않는 크롤러가 HTML에서 얻는 것. */
export function readHtml(html) {
  const source = String(html ?? '');
  const live = dropOpenTail(replaceBetween(source, '<!--', '-->', blank));
  const liveLine = lineCounter(live);
  const jsonLd = [];
  let scripts = 0;
  for (const e of elements(live, 'script')) {
    const type = (attributes(e.tag).type ?? '').toLowerCase();
    if (type === 'application/ld+json') {
      const entry = { line: liveLine(e.start), types: [], error: null };
      try {
        const collect = (node) => {
          if (Array.isArray(node)) return node.forEach(collect);
          if (!node || typeof node !== 'object') return;
          if (node['@type']) entry.types.push(...[node['@type']].flat());
          if (node['@graph']) collect(node['@graph']);
        };
        collect(JSON.parse(e.inner));
      } catch (error) {
        entry.error = error.message;
      }
      jsonLd.push(entry);
    } else scripts += 1;
  }
  const markup = replaceElements(live, 'script|style|template|svg', blank);
  const markupLine = lineCounter(markup);
  const metas = [...markup.matchAll(/<meta\b[^>]*>/gi)].map((m) => ({ ...attributes(m[0]), line: markupLine(m.index) }));
  const links = [...markup.matchAll(/<link\b[^>]*>/gi)].map((m) => attributes(m[0]));
  const htmlTag = markup.match(/<html\b[^>]*>/i);
  const [title] = elements(markup, 'title');
  const text = (s) => decode(replaceBetween(s, '<', '>', () => ' ')).replace(/\s+/g, ' ').trim();
  const [head] = elements(markup, 'head');
  const body = replaceElements(head ? `${markup.slice(0, head.start)} ${markup.slice(head.end)}` : markup, 'title|noscript', () => ' ');
  const blocks = body
    .replace(/<\/?(?:p|div|li|ul|ol|h[1-6]|br|tr|td|th|dt|dd|section|article|header|footer|main|nav|aside|figure|blockquote|table|form|button)\b[^>]*>/gi, '\u0000')
    .split('\u0000').map(text).flatMap((b) => b.split(/(?<=[.!?。])\s+/)).filter((b) => b.length > 1);
  return {
    sentences: [...new Set(blocks)],
    lang: htmlTag ? attributes(htmlTag[0]).lang ?? '' : '',
    title: title ? text(title.inner) : '',
    titleLine: title ? lineAt(markup, title.start) : 1,
    description: metas.find((m) => m.name?.toLowerCase() === 'description')?.content?.trim() ?? '',
    robotsMeta: metas.filter((m) => ['robots', 'googlebot'].includes(m.name?.toLowerCase())),
    canonical: links.find((l) => (l.rel ?? '').toLowerCase().split(/\s+/).includes('canonical'))?.href ?? '',
    headings: [...elements(body, 'h1')].map((e) => text(e.inner)).filter(Boolean),
    jsonLd,
    scripts,
    text: text(body),
    emptyApp: hasEmptyRoot(body),
  };
}

const compact = (s) => s.toLowerCase().replace(/[\s\-_.·]/g, '');
const GENERIC_TITLES = /^(home|index|untitled|document|react app|vite app|vite \+ react(?: \+ ts)?|create next app|홈|메인)$/i;
const ORG_TYPES = /(Organization|Business|Store|Corporation|Restaurant|Brand|Product|SoftwareApplication|WebApplication|Hotel|Clinic|Dentist|Physician|School|Person|Service)$/;

/** 고친 뒤의 모습. 이름과 주소는 자리 표시이므로 그대로 붙여 넣지 않는다. */
export function exampleFor(id) {
  if (id.startsWith('blocked-')) {
    const bot = SEARCH_BOTS.find((b) => id === `blocked-${b.token.toLowerCase()}`);
    return `User-agent: ${bot.token}\nDisallow: /admin    # 비공개 경로만 남기고 "Disallow: /"는 지웁니다`;
  }
  return {
    'training-blocked': '',
    'robots-unreadable': 'User-agent: *\nAllow: /',
    'sitemap-missing': '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>https://내주소/</loc></url>\n</urlset>',
    'sitemap-unlisted': 'Sitemap: https://내주소/sitemap.xml',
    noindex: '지울 줄: <meta name="robots" content="noindex">',
    nosnippet: '지울 줄: <meta name="robots" content="nosnippet">',
    'empty-without-js': '<div id="root"><h1>브랜드명</h1><p>화면과 같은 본문이 첫 HTML에 있어야 합니다</p></div>',
    title: '<title>브랜드명 | 하는 일</title>',
    description: '<meta name="description" content="이 페이지에 실제로 있는 내용을 한두 문장으로">',
    h1: '<h1>이 페이지의 주제</h1>',
    lang: '<html lang="ko">',
    canonical: '<link rel="canonical" href="https://내주소/이-페이지">',
    'jsonld-invalid': '<script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"브랜드명"}</script>',
    'jsonld-identity': '<script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"브랜드명","url":"https://내주소/"}</script>',
    'brand-missing': '<p>브랜드명은 무엇을 하는 곳입니다.</p>',
  }[id] ?? '';
}

const FILLER = /^(추천|추천해|어디|어느|어떤|무엇|뭐|뭐가|누구|가장|제일|좋은|좋아|좋을까|괜찮은|잘하는|유명한|인기|알려|해줘|줘|있어|있는|있을까|하는|하기|할|때|일찍|많이|요즘|근처|곳|것|순위|비교|브랜드|업체|best|top|the|for|what|which|are|is|in|of|to|and|a)$/i;
const PARTICLE = /(으로|에서|에게|까지|부터|이나|은|는|이|가|을|를|의|에|로|과|와|도|만)$/;

/** 질문을 뜻이 있는 낱말로 줄인다. 형태소 분석이 아니라 대략적인 추정이다. */
export function questionWords(question) {
  const words = question.replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean)
    .filter((w) => !FILLER.test(w) && !/(추천|알려|골라)(해|줘|주|드)/.test(w) && !/(까요?|나요|인가요?|이야|어디야|뭐야|뭐예요)$/.test(w))
    // "여는", "쓰는" 같은 두 글자 꾸밈말은 버리고, "선물하기"는 "선물"로 줄인다.
    .filter((w) => !/^[가-힣]는$/.test(w))
    .map((w) => (w.length > 3 ? w.replace(/(하기|하는|할)$/, '') : w))
    .map((w) => (w.length > 2 ? w.replace(PARTICLE, '') : w))
    .filter((w) => w.length > 1 && !FILLER.test(w));
  return [...new Set(words)];
}

/** GenRank 질문의 낱말이 사이트 글에 있는지 찾는다. 띄어쓰기 차이는 무시한다. */
export function matchQuestions(questions, htmls) {
  const text = compact(htmls.map((html) => { const r = readHtml(html); return `${r.title} ${r.description} ${r.text}`; }).join(' '));
  return questions.map((q) => {
    const words = questionWords(q.text);
    const missing = words.filter((w) => !text.includes(compact(w)));
    return { text: q.text, found: words.filter((w) => !missing.includes(w)), missing };
  });
}

const SURFACE_BOTS = [[/chatgpt|openai|gpt/i, 'OAI-SearchBot'], [/claude/i, 'Claude-SearchBot'], [/perplexity/i, 'PerplexityBot'], [/gemini|google/i, 'Googlebot'], [/copilot|bing/i, 'Bingbot'], [/naver|네이버/i, 'Yeti']];

/** AI별 언급 횟수(상위 질문 합계) 옆에 그 회사의 검색 크롤러가 막혔는지 둔다. 원인이라는 뜻은 아니다. */
export function surfacesWithCrawlers(report, crawlers) {
  const totals = new Map();
  for (const m of report.questions.flatMap((q) => q.models)) {
    const t = totals.get(m.name) ?? { name: m.name, mentions: 0, trials: 0 };
    t.mentions += m.mentions; t.trials += m.trials;
    totals.set(m.name, t);
  }
  return [...totals.values()].map((t) => {
    const bot = SURFACE_BOTS.find(([re]) => re.test(t.name))?.[1] ?? null;
    return { ...t, bot, access: bot ? crawlers[bot]?.state ?? null : null };
  });
}

/**
 * @param site { robots: {found, text, unreadable?, path?}, sitemap: boolean|null,
 *               pages: [{ path, html, isHome? }], brand?: string }
 */
export function auditSite(site) {
  const findings = [];
  const add = (id, severity, file, line, title, why, how) =>
    findings.push({ key: `${id}@${file}`, id, severity, file, line, title, why, how, example: exampleFor(id) });

  const robotsFile = site.robots?.path ?? 'robots.txt';
  const robots = parseRobots(site.robots?.found ? site.robots.text : '');
  const crawlers = {};
  for (const bot of [...SEARCH_BOTS, ...TRAINING_BOTS]) {
    crawlers[bot.token] = site.robots?.unreadable ? { state: 'unknown', line: null } : crawlerAccess(robots, bot.token);
  }
  if (site.robots?.unreadable) {
    add('robots-unreadable', 'high', robotsFile, null, 'robots.txt를 읽지 못합니다',
      '서버 오류로 읽히지 않으면 사이트 전체를 건너뛰는 크롤러가 있습니다.', 'robots.txt가 200 또는 404로 응답하게 고칩니다.');
  }
  for (const bot of SEARCH_BOTS) {
    const access = crawlers[bot.token];
    if (access.state === 'closed') {
      add(`blocked-${bot.token.toLowerCase()}`, 'high', robotsFile, access.line, `${bot.label}(${bot.token})이 첫 화면을 못 읽습니다`,
        '검색용 크롤러가 막히면 이 사이트를 근거로 답하기 어렵습니다.',
        `의도한 차단인지 확인하고, 아니면 ${bot.token}에 첫 화면을 허용합니다. 비공개 경로의 Disallow는 남깁니다.`);
    }
  }
  const closedTraining = TRAINING_BOTS.filter((b) => crawlers[b.token].state === 'closed');
  if (closedTraining.length) {
    add('training-blocked', 'info', robotsFile, crawlers[closedTraining[0].token].line,
      `학습용 크롤러 차단: ${closedTraining.map((b) => b.token).join(', ')}`,
      '학습 허용 여부는 운영자의 정책입니다. 문제로 세지 않습니다.', '사용자가 요청하지 않으면 바꾸지 않습니다.');
  }
  if (site.sitemap === false) {
    add('sitemap-missing', 'medium', 'sitemap.xml', null, '사이트맵이 없습니다',
      '크롤러가 링크만으로는 찾지 못하는 페이지를 놓칠 수 있습니다.', '실제로 공개된 주소만 담은 sitemap.xml을 만들고 robots.txt에 적습니다.');
  } else if (site.sitemap && !robots.sitemaps.length && !site.robots?.unreadable) {
    add('sitemap-unlisted', 'low', robotsFile, null, 'robots.txt에 사이트맵 주소가 없습니다',
      '사이트맵이 있어도 크롤러가 위치를 모를 수 있습니다.', 'Sitemap: 뒤에 전체 주소를 적습니다.');
  }

  const pages = site.pages.map((page) => ({ ...page, read: readHtml(page.html) }));
  for (const { path, read, isHome } of pages) {
    const directives = read.robotsMeta.map((m) => ({ line: m.line, list: (m.content ?? '').toLowerCase().split(/[\s,]+/) }));
    const hidden = directives.find((d) => d.list.includes('noindex') || d.list.includes('none'));
    const nosnippet = directives.find((d) => d.list.includes('nosnippet') || d.list.includes('max-snippet:0'));
    if (hidden) add('noindex', 'high', path, hidden.line, '검색에서 빼 달라는 noindex가 있습니다',
      '이 페이지는 검색 결과와 검색 기반 AI 답변에서 빠집니다.', '공개할 페이지가 맞는지 확인한 뒤 noindex를 지웁니다.');
    if (nosnippet) add('nosnippet', 'medium', path, nosnippet.line, '본문 인용을 막는 nosnippet이 있습니다',
      'Google은 이 설정이 있는 본문을 AI 개요의 직접 입력으로 쓰지 않습니다.', '인용을 막을 이유가 없으면 지웁니다.');
    // 한국어는 짧은 글도 뜻이 충분하므로 글자 수는 거의 빈 경우만 잡고, 빈 앱 껍데기를 함께 본다.
    if (read.scripts > 0 && (read.emptyApp || read.text.length < 40)) add('empty-without-js', 'high', path, null,
      `자바스크립트 없이는 본문이 ${read.text.length}자뿐입니다`,
      '스크립트를 실행하지 않는 크롤러에는 빈 페이지로 보입니다.', '서버 렌더링이나 정적 생성으로 핵심 본문을 첫 HTML에 넣습니다.');
    if (!read.title || GENERIC_TITLES.test(read.title)) add('title', 'high', path, read.titleLine,
      read.title ? `제목이 "${read.title}"입니다` : '제목(title)이 없습니다',
      '무엇을 하는 곳인지 제목으로 구분할 수 없습니다.', '브랜드 이름과 하는 일을 함께 적습니다.');
    if (!read.description) add('description', 'medium', path, null, '설명(meta description)이 없습니다',
      '검색 결과에 보일 요약을 직접 정할 수 없습니다.', '페이지에 실제로 있는 내용을 한두 문장으로 요약합니다.');
    if (!read.headings.length) add('h1', 'low', path, null, '큰 제목(h1)이 없습니다',
      '페이지의 주제를 구조로 알 수 없습니다.', '페이지 주제를 담은 h1을 하나 둡니다.');
    if (!read.lang) add('lang', 'low', path, 1, '문서 언어(lang)가 없습니다',
      '화면 낭독기와 번역기가 언어를 추측해야 합니다.', 'html 태그에 lang="ko"처럼 본문 언어를 적습니다.');
    if (!read.canonical) add('canonical', 'low', path, null, '대표 주소(canonical)가 없습니다',
      '같은 글이 여러 주소로 열리면 신호가 나뉠 수 있습니다.', '이 페이지의 대표 주소를 전체 URL로 적습니다.');
    for (const block of read.jsonLd.filter((j) => j.error)) add('jsonld-invalid', 'medium', path, block.line,
      '구조화 데이터(JSON-LD) 문법이 깨졌습니다', `읽는 쪽에서 통째로 버립니다. ${block.error}`, 'JSON 문법을 고칩니다.');
    if (isHome) {
      if (!read.jsonLd.some((j) => j.error) && !read.jsonLd.some((j) => j.types.some((t) => ORG_TYPES.test(t)))) {
        add('jsonld-identity', 'medium', path, null, '누구의 사이트인지 알려 주는 구조화 데이터가 없습니다',
          '이름, 주소, 공식 채널을 기계가 확실하게 읽을 방법이 없습니다.', '화면에 있는 사실만으로 Organization이나 LocalBusiness JSON-LD를 넣습니다.');
      }
      if (site.brand && !compact(`${read.title} ${read.text}`).includes(compact(site.brand))) {
        add('brand-missing', 'high', path, null, `첫 화면의 글에 이름(${site.brand})이 없습니다`,
          '이름이 로고 이미지에만 있으면 글을 읽는 크롤러는 브랜드를 알 수 없습니다.', '제목과 본문에 브랜드 이름을 글자로 적습니다.');
      }
    }
  }
  findings.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  return {
    findings,
    crawlers,
    pages: pages.map(({ path, read }) => ({ path, title: read.title, textLength: read.text.length, text: read.text.slice(0, 600) })),
  };
}

/** 시험 답으로 쓸 만한 문장을 질문과 겹치는 낱말이 많은 순서로 고른다. 최종 판단은 사람이나 에이전트가 한다. */
export function candidateSentences(question, htmls, limit = 3) {
  const words = questionWords(question).map(compact);
  return [...new Set(htmls.flatMap((html) => readHtml(html).sentences))]
    .filter((s) => compact(s).length >= MIN_QUOTE)
    .map((s) => ({ s, hits: words.filter((w) => compact(s).includes(w)).length }))
    .filter((c) => c.hits > 0).sort((a, b) => b.hits - a.hits).slice(0, limit).map((c) => c.s);
}

const MIN_QUOTE = 8;

/**
 * GenRank.com의 질문을 시험 문제로, 사이트의 문장을 답으로 채점한다.
 * 답이 맞는지는 문제를 만들 때 정하고, 채점은 그 문장이 크롤러가 읽는 글에 남아 있는지만 본다.
 * 그래서 AI를 부르지 않고도 언제나 같은 결과가 나온다.
 *
 * @param exam { questions: [{ slug, text, answer: { quote } | { skip } | null }], absent?: [크롤러 이름] }
 * @param site { robots, pages: [{ path, route, html }] }
 */
export function gradeExam(exam, site) {
  const robots = parseRobots(site.robots?.found ? site.robots.text : '');
  const pages = site.pages.map((p) => {
    const read = readHtml(p.html);
    const hidden = read.robotsMeta.some((m) => /\b(noindex|none)\b/i.test(m.content ?? ''));
    return { path: p.path, route: p.route ?? '/', hidden, text: compact(`${read.title} ${read.text}`) };
  });
  const questions = exam.questions.map((q, i) => {
    const base = { no: i + 1, slug: q.slug, text: q.text, quote: q.answer?.quote ?? null, page: null };
    if (q.answer?.skip) return { ...base, state: 'skip', reason: q.answer.skip };
    if (!q.answer?.quote) return { ...base, state: 'blank' };
    const quote = compact(q.answer.quote);
    if (quote.length < MIN_QUOTE) return { ...base, state: 'short' };
    const found = pages.filter((p) => p.text.includes(quote));
    if (!found.length) return { ...base, state: 'lost' };
    const open = found.filter((p) => !p.hidden);
    return { ...base, state: open.length ? 'right' : 'hidden', page: (open[0] ?? found[0]).path, routes: (open.length ? open : found).map((p) => p.route) };
  });
  const counted = questions.filter((q) => q.state !== 'skip');
  const absent = new Set((exam.absent ?? []).map((t) => t.toLowerCase()));
  const students = SEARCH_BOTS.map((bot) => {
    const canRead = (q) => !site.robots?.unreadable && q.routes.some((r) => crawlerAccess(robots, bot.token, r).state !== 'closed');
    return {
      ...bot,
      right: counted.filter((q) => q.state === 'right' && canRead(q)).length,
      // noindex와 겹쳐도 차단은 따로 알려야 하나를 고친 뒤에 또 실패하지 않는다.
      blocked: counted.filter((q) => q.routes && !canRead(q)).length,
      total: counted.length,
      excused: absent.has(bot.token.toLowerCase()),
    };
  });
  const right = counted.filter((q) => q.state === 'right').length;
  const problems = [
    ...(questions.some((q) => q.quote) ? [] : ['아직 적은 답이 없습니다. 답을 하나 이상 적어야 채점할 수 있습니다.']),
    ...questions.filter((q) => q.state === 'lost').map((q) => `${q.no}번 답이 사이트에서 사라졌습니다: "${q.quote}"`),
    ...questions.filter((q) => q.state === 'hidden').map((q) => `${q.no}번 답이 있는 페이지에 noindex가 붙었습니다: ${q.page}`),
    ...questions.filter((q) => q.state === 'short').map((q) => `${q.no}번 답이 너무 짧습니다. ${MIN_QUOTE}자 이상인 문장을 적으세요.`),
    ...students.filter((s) => !s.excused && s.blocked).map((s) => `${s.label}(${s.token}) 크롤러가 robots.txt에 막혀 답 ${s.blocked}개를 읽지 못합니다.`),
  ];
  return { right, total: counted.length, questions, students, problems, passed: problems.length === 0 };
}

/** 가장 많이 언급된 분야의 절반 이상 언급된 것 가운데 가장 구체적인 분야. "서비스" 같은 최상위 분야를 피한다. */
export function mainCategory(categories) {
  const most = Math.max(0, ...categories.map((c) => c.mentions_4w));
  return categories.filter((c) => c.mentions_4w >= most / 2).sort((a, b) => b.level - a.level || b.mentions_4w - a.mentions_4w)[0] ?? null;
}

export function countFindings(result) {
  const count = { high: 0, medium: 0, low: 0, info: 0 };
  for (const f of result.findings) count[f.severity] += 1;
  return count;
}

export function compareAudits(before, after) {
  const was = new Set(before.findings.map((f) => f.key));
  const is = new Set(after.findings.map((f) => f.key));
  return {
    fixed: before.findings.filter((f) => !is.has(f.key)),
    remaining: after.findings.filter((f) => was.has(f.key)),
    added: after.findings.filter((f) => !was.has(f.key)),
  };
}

/** GenRank.com 응답에서 고칠 때 필요한 것만 추린다. 횟수는 원본 그대로 두고 비율을 만들지 않는다. */
export function summarizeGenRank({ overview, models, questions, citations }) {
  const names = new Map((models?.models ?? []).map((m) => [m.model_id, m.name]));
  const label = (id) => names.get(id) ?? id;
  const current = (m) => !names.size || names.has(m.model_id);
  const own = overview.entity.site?.host ?? hostOf(overview.entity.website);
  const asked = (overview.questions ?? []).map((q) => ({
    slug: q.slug,
    text: q.text,
    models: (q.models ?? []).filter(current).map((m) => ({ name: label(m.model_id), mentions: m.mentions, trials: m.trials, cited: m.cited ?? null })),
  }));
  const seen = new Set(asked.map((q) => q.slug));
  const usedDomains = new Set((overview.sources ?? []).map((s) => s.domain));
  return {
    source: 'GenRank.com',
    generatedAt: overview.meta?.generated_at ?? null,
    entity: { id: overview.entity.id, slug: overview.entity.slug, name: overview.entity.name, aliases: overview.entity.aliases ?? [] },
    ranks: (overview.categories ?? []).map((c) => ({ key: c.key, name: c.name_ko ?? c.name_en, rank: c.rank, total: c.total, mentions: c.mentions_4w, questions: c.questions })),
    questions: asked,
    // overview는 상위 10개 질문만 주므로 여기 있다고 "언급 0"으로 단정할 수 없다.
    otherQuestions: (questions?.questions ?? []).filter((q) => q.status === 'active' && !seen.has(q.slug)).map((q) => ({ slug: q.slug, text: q.text })),
    peers: (overview.co_mentions ?? []).slice(0, 8).map((p) => ({ name: p.name, answers: p.answers })),
    citedWithBrand: (overview.sources ?? []).slice(0, 10).map((s) => ({ domain: s.domain, type: s.type, answers: s.answers, own: s.domain === own })),
    citedElsewhere: (citations?.domains ?? []).filter((d) => !usedDomains.has(d.domain) && d.domain !== own && d.domain !== 'genrank.com').slice(0, 10)
      .map((d) => ({ domain: d.domain, type: d.type, responses: d.responses, urls: (d.urls ?? []).slice(0, 2).map((u) => ({ url: shortUrl(u.url), title: u.title })) })),
    site: overview.entity.site ?? null,
    partial: overview.partial ?? [],
  };
}

function shortUrl(value) {
  try {
    const url = new URL(value);
    for (const [k, v] of [...url.searchParams]) if (v.length > 60) url.searchParams.delete(k);
    return url.href;
  } catch { return value; }
}

function hostOf(url) {
  if (!url) return null;
  try { return new URL(/^https?:/i.test(url) ? url : `https://${url}`).hostname.replace(/^www\./, ''); } catch { return null; }
}
