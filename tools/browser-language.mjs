// Locale negotiation is client-side so both links also work on a static host.
export function preferredLanguage(languages) {
  for (const language of languages) {
    const primary = language.toLowerCase().split(/[-_]/)[0];
    if (primary === 'zh' || primary === 'en') return primary;
  }
  return 'en';
}

function applyBrowserLanguage() {
  const key = 'tinyhongqiao.language';
  const url = new URL(location.href);
  const valid = value => value === 'zh' || value === 'en';
  const explicit = url.searchParams.get('lang');
  let saved;
  try { saved = localStorage.getItem(key); } catch {}
  const locale = valid(explicit) ? explicit : valid(saved) ? saved
    : preferredLanguage(navigator.languages?.length ? navigator.languages : [navigator.language || '']);
  const english = document.getElementById('english-page');
  if (locale === 'en') {
    document.documentElement.lang = 'en';
    document.title = english.dataset.title;
    document.querySelector('meta[name="description"]').content = english.dataset.description;
    document.body.replaceChildren(english.content);
  } else {
    english.remove();
  }
  const toggle = document.querySelector('#language-link, .language');
  const next = locale === 'en' ? 'zh' : 'en';
  url.searchParams.set('lang', next);
  toggle.href = url.href;
  toggle.removeAttribute('hreflang');
  toggle.addEventListener('click', event => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    try { localStorage.setItem(key, next); } catch { return; }
    event.preventDefault();
    url.searchParams.delete('lang');
    // Reload the shared simulation at the same address, keeping any active focus timer.
    if (url.href === location.href) location.reload();
    else location.replace(url.href);
  });
}

function split(html) {
  const module = html.match(/<script type="module" src="[^"]+"><\/script>/)?.[0];
  if (!module) throw new Error('Expected page module');
  const page = html.replace(module, '').match(/^([\s\S]*?<body>)([\s\S]*?)(<\/body>[\s\S]*)$/);
  if (!page) throw new Error('Expected page body');
  return { head: page[1], body: page[2], end: page[3], module };
}

export function browserLanguagePage(chinese, english) {
  const zh = split(chinese);
  const en = split(english);
  const title = en.head.match(/<title>([^<]+)<\/title>/)?.[1];
  const desc = en.head.match(/<meta name="description" content="([^"]+)">/)?.[1];
  if (!title || !desc) throw new Error('Expected English page metadata');
  const attr = value => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
  // Use the translated template before either simulation module runs.
  const body = en.body.replaceAll('href="/en/focus/"', 'href="/focus/"').replaceAll('href="/en/"', 'href="/"');
  return zh.head + zh.body
    + '<template id="english-page" data-title="' + attr(title) + '" data-description="' + attr(desc) + '">' + body + '</template>\n'
    + '<script>' + preferredLanguage.toString() + '\n(' + applyBrowserLanguage.toString() + ')();</script>\n'
    + zh.module + '\n' + zh.end;
}
