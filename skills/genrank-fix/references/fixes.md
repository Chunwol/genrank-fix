# 고치는 위치와 코드

예시의 이름과 주소는 자리 표시다. 실제 값은 사이트나 사용자에게서 가져온다.

## 목차

- robots.txt
- 제목, 설명, canonical, lang
- 구조화 데이터
- 사이트맵
- 자바스크립트 없이 보이는 본문
- 코드를 만질 수 없는 사이트

## robots.txt

| 환경 | 위치 |
|---|---|
| Next.js App Router | `app/robots.ts` 또는 `app/robots.txt` |
| Vite, Astro, Nuxt, Next.js Pages Router | `public/robots.txt` |
| SvelteKit, Hugo | `static/robots.txt` |

크롤러는 자기 이름이 적힌 그룹이 있으면 `*` 그룹을 **무시한다**. 이름을 따로 적을 때는 비공개 경로도 다시 적어야 한다.

```text
User-agent: *
Disallow: /admin

# 이름을 적은 그룹에는 /admin을 다시 적는다
User-agent: OAI-SearchBot
Disallow: /admin

# 학습용 차단은 검색 허용과 별개다
User-agent: GPTBot
Disallow: /

Sitemap: https://example.com/sitemap.xml
```

`*`의 전체 차단을 풀면 거기에 기대던 학습용 크롤러(GPTBot, ClaudeBot, Google-Extended)도 풀린다. 기존 정책을 유지하려면 학습용 그룹을 따로 만들어 `Disallow: /`를 적는다.

robots.txt는 접근 제어가 아니다. 비공개 페이지는 로그인으로 막는다.

## 제목, 설명, canonical, lang

정적 HTML:

```html
<html lang="ko">
<title>브랜드명 | 하는 일</title>
<meta name="description" content="페이지에 실제로 있는 내용을 한두 문장으로">
<link rel="canonical" href="https://example.com/">
```

Next.js App Router는 `app/layout.tsx`의 `<html lang="ko">`와 각 페이지의 `metadata`를 쓴다.

```ts
export const metadata = {
  metadataBase: new URL('https://example.com'),
  title: '브랜드명 | 하는 일',
  description: '페이지에 실제로 있는 내용을 한두 문장으로',
  alternates: { canonical: '/' },
};
```

canonical은 페이지마다 다르다. 공통 레이아웃에 첫 화면 주소를 고정하면 다른 페이지가 검색에서 빠질 수 있다.

## 구조화 데이터

첫 화면에 하나만 둔다. 매장이 있으면 `LocalBusiness`나 더 정확한 하위 유형, 없으면 `Organization`을 쓴다. 근거가 없는 속성은 빼고, 화면에도 보이는 값만 넣는다.

```html
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "Organization",
  "name": "브랜드명",
  "url": "https://example.com/",
  "sameAs": ["https://www.instagram.com/공식계정"]
}
</script>
```

사용자 입력이나 DB 값을 넣을 때는 `JSON.stringify(data).replace(/</g, '\\u003c')`로 `</script>`가 끼어들지 못하게 한다.

## 사이트맵

프레임워크 기능을 먼저 쓴다. Next.js는 `app/sitemap.ts`, Astro는 `@astrojs/sitemap`, Hugo는 기본 제공이다. 로그인 뒤 페이지, noindex 페이지, 리디렉션 주소는 넣지 않는다. `lastmod`는 실제 수정일을 알 때만 적는다.

## 자바스크립트 없이 보이는 본문

| 현재 | 제안 |
|---|---|
| Vite + React/Vue SPA, 페이지가 적음 | 빌드할 때 공개 페이지만 미리 렌더링 |
| Next.js에서 최상위가 `'use client'`이고 데이터를 `useEffect`로 받음 | 본문 데이터를 서버 컴포넌트에서 받기 |
| 로그인 뒤 쓰는 앱 | 앱은 그대로 두고 소개 페이지만 정적 HTML로 분리 |

`noscript`에 글을 넣는 것은 해결이 아니다. 실제 화면과 같은 본문이 첫 HTML에 있어야 한다.

## 코드를 만질 수 없는 사이트

워드프레스는 설정 → 읽기의 "검색 엔진 가시성" 항목이 켜져 있으면 사이트 전체에 noindex가 붙는다. 제목과 설명은 테마나 SEO 플러그인이 만들므로 한 곳에서만 관리한다. 여러 곳에서 만들면 태그가 겹친다.

아임웹, 카페24 같은 사이트 제작 서비스는 관리자 화면의 검색 노출(SEO) 설정에서 바꾼다. 메뉴 이름은 서비스와 시기에 따라 다르므로 단정하지 말고, 바꿀 값(제목, 설명, robots.txt 내용)을 완성해서 건넨다. 바꾼 뒤에는 배포 주소로 다시 점검한다.
