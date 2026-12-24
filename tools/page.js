// 모든 페이지가 지나가는 틀. 주소마다 제목, 설명, 대표 주소, 공유 그림(og:image)을 따로 적는다.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { showDate } from '../src/match.js';
import { GENRANK, dayText, esc } from '../src/view.js';

export async function save(dist, file, text) {
  const full = path.resolve(dist, file);
  if (!full.startsWith(dist + path.sep)) throw new Error(`dist 밖에는 쓰지 않습니다: ${file}`);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, text);
}

/** page(주소, { title, description, og, body })를 부르면 그 주소에 HTML 한 쪽을 만든다. urls에는 사이트맵에 넣을 주소가 쌓인다. */
export function pages({ site, repo, dist, week, category, register }) {
  const urls = [];
  const NAV = [['', '잠금화면'], ['r/', '지역'], ['found/', '폐업'], [`c/${category}/`, '질문']];
  async function page(url, { title, description, body, og = 'home', file = `${url}index.html`, root = '../'.repeat(url.split('/').length - 1) }) {
    const canonical = `${site}${url.split('/').map(encodeURIComponent).join('/')}`;
    if (file !== '404.html') urls.push(canonical);
    await save(dist, file, `<!doctype html>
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
<meta property="og:image" content="${site}og/${encodeURIComponent(og)}.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(title)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#00583c">
<link rel="icon" href="${root}icon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Gothic+A1:wght@500;700;900&display=swap">
<link rel="stylesheet" href="${root}style.css">
<script type="module" src="${root}app.js"></script>
</head>
<body>
<a class="skip" href="#main">본문으로</a>
<header class="top"><a class="brand" href="${root}">가기 전에</a><nav aria-label="메뉴">${NAV.map(([href, text]) => `<a href="${root}${href}">${text}</a>`).join('')}</nav></header>
<main id="main">
<p id="late" class="late" data-week="${week}" hidden>${dayText(week)} 주 측정까지만 반영된 화면입니다. 더 새로운 답은 <a href="${GENRANK}/c/${category}">GenRank.com</a>에서 볼 수 있습니다.</p>
${typeof body === 'function' ? body(root) : body}
</main>
<footer>
<p><b>위급하면 이 화면보다 전화가 먼저입니다.</b> 인허가 기록에는 진료 시간이 없습니다. 밤에 문을 여는지는 전화로 확인하세요.</p>
<p>AI 답변: Source: <a href="${GENRANK}">GenRank.com</a>, ${dayText(week)} 주 측정. 영업 상태: <a href="${register.url}">${register.source}</a>, ${showDate(register.updated)}까지. 두 자료를 맞춘 결과와 숫자는 이 사이트가 계산한 것이며 GenRank.com의 순위나 보증이 아닙니다.</p>
<p><a href="${repo}">소스 코드</a> <a href="${repo}/issues/new?title=${encodeURIComponent('기록이 다릅니다: ')}">틀린 곳 알리기</a> <a href="${root}demo/">병원 홈페이지를 고치는 도구</a></p>
</footer>
</body>
</html>
`);
  }
  return { page, urls };
}
