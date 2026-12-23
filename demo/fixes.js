// 체험 페이지의 "고치기". 실제 스킬에서는 에이전트가 프로젝트 소스에 맞춰 고친다.
import { auditSite, parseRobots, TRAINING_BOTS } from '../skills/genrank-fix/scripts/core.mjs';

export const inspect = (s) => auditSite({
  robots: { found: Boolean(s.robots.trim()), text: s.robots },
  sitemap: /<(urlset|sitemapindex)\b/i.test(s.sitemap),
  pages: [{ path: 'index.html', html: s.html, isHome: true }],
  brand: s.brand.trim(),
});

const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const homeUrl = (value) => { try { const u = new URL(value); return /^https?:$/.test(u.protocol) ? u.origin + '/' : null; } catch { return null; } };
const intoHead = (html, tag) => (/<\/head\s*>/i.test(html)
  ? html.replace(/([ \t]*)<\/head\s*>/i, (m, pad) => `${pad}  ${tag}\n${pad}</head>`)
  : /<html\b[^>]*>/i.test(html) ? html.replace(/<html\b[^>]*>/i, (m) => `${m}\n<head>\n  ${tag}\n</head>`) : `<head>\n  ${tag}\n</head>\n${html}`);
const intoBody = (html, tag) => (/<body\b[^>]*>/i.test(html) ? html.replace(/<body\b[^>]*>/i, (m) => `${m}\n  ${tag}`) : `${html}\n${tag}`);

function openCrawler(text, line) {
  const lines = text.split(/\r\n|\r|\n/);
  const { groups } = parseRobots(text);
  const group = groups.find((g) => g.rules.some((r) => r.line === line));
  // 이름을 적은 그룹은 * 그룹을 무시하므로, 비공개 경로를 옮겨 적는다.
  const kept = group.agents.includes('*') ? [] : groups.filter((g) => g.agents.includes('*'))
    .flatMap((g) => g.rules).filter((r) => !r.allow && !/^\/\*?\$?$/.test(r.path)).map((r) => `Disallow: ${r.path}`);
  lines.splice(line - 1, 1, ...(kept.length ? kept : ['Allow: /']));
  return lines.join('\n');
}

/** 고친 상태를 돌려준다. 자동으로 고칠 수 없으면 이유를 돌려준다. */
export function fix(state, finding) {
  const s = { ...state };
  const brand = s.brand.trim();
  const about = s.about.trim();
  const url = homeUrl(s.url.trim());
  const need = (ok, what) => { if (!ok) throw new Error(`"고칠 때 쓸 사실"에 ${what} 적어 주세요.`); };
  try {
    if (finding.id.startsWith('blocked-')) {
      const before = inspect(s);
      s.robots = openCrawler(s.robots, finding.line);
      const opened = TRAINING_BOTS.filter((b) => before.crawlers[b.token].state === 'closed' && inspect(s).crawlers[b.token].state !== 'closed');
      if (opened.length) s.robots = `${s.robots.trimEnd()}\n\n${opened.map((b) => `User-agent: ${b.token}`).join('\n')}\nDisallow: /\n`;
    } else if (finding.id === 'sitemap-missing') {
      need(url, '사이트 주소를');
      s.sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${esc(url)}</loc></url>\n</urlset>`;
    } else if (finding.id === 'sitemap-unlisted') {
      need(url, '사이트 주소를');
      s.robots = `${s.robots.trimEnd()}\n\nSitemap: ${url}sitemap.xml\n`.trimStart();
    } else if (finding.id === 'noindex' || finding.id === 'nosnippet') {
      s.html = s.html.replace(/[ \t]*<meta\b[^>]*\bname\s*=\s*["']?(?:robots|googlebot)\b[^>]*>[ \t]*\n?/gi, '');
    } else if (finding.id === 'title') {
      need(brand && about, '이름과 하는 일을');
      const tag = `<title>${esc(`${brand} | ${about}`)}</title>`;
      s.html = /<title\b[^>]*>[\s\S]*?<\/title\s*>/i.test(s.html) ? s.html.replace(/<title\b[^>]*>[\s\S]*?<\/title\s*>/i, () => tag) : intoHead(s.html, tag);
    } else if (finding.id === 'description') {
      need(brand && about, '이름과 하는 일을');
      s.html = intoHead(s.html, `<meta name="description" content="${esc(`${brand}. ${about}`)}">`);
    } else if (finding.id === 'canonical') {
      need(url, '사이트 주소를');
      s.html = intoHead(s.html, `<link rel="canonical" href="${esc(url)}">`);
    } else if (finding.id === 'jsonld-identity') {
      need(brand && url, '이름과 사이트 주소를');
      const data = JSON.stringify({ '@context': 'https://schema.org', '@type': 'Organization', name: brand, url }).replace(/</g, '\\u003c');
      s.html = intoHead(s.html, `<script type="application/ld+json">${data}</script>`);
    } else if (finding.id === 'lang') {
      s.html = /<html\b/i.test(s.html) ? s.html.replace(/<html\b/i, '<html lang="ko"') : `<html lang="ko">\n${s.html}`;
    } else if (finding.id === 'h1' || finding.id === 'brand-missing') {
      need(brand, '이름을');
      s.html = intoBody(s.html, finding.id === 'h1' ? `<h1>${esc(brand)}</h1>` : `<p>${esc(about ? `${brand}. ${about}` : brand)}</p>`);
    } else {
      return { reason: '코드 구조를 봐야 고칠 수 있습니다. 스킬을 설치하면 프로젝트 안에서 방법을 제안합니다.' };
    }
  } catch (error) {
    return { reason: error.message };
  }
  if (inspect(s).findings.some((f) => f.key === finding.key)) return { reason: '여기서는 자동으로 고치지 못했습니다. 코드를 직접 확인하세요.' };
  const linesOf = (x) => [x.robots, x.html, x.sitemap].join('\n').split('\n').map((l) => l.trim()).filter(Boolean);
  // 이미 있던 줄과 똑같은 줄이 새로 생길 수 있어 개수까지 비교한다.
  const old = linesOf(state);
  const changed = linesOf(s).filter((l) => { const at = old.indexOf(l); if (at < 0) return true; old.splice(at, 1); return false; });
  return { state: s, changed };
}
