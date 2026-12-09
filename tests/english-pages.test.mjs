import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { place, localized } from '../public/i18n.mjs';
import { englishAirportPage } from '../tools/localize-html.mjs';
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('English airport template shares the same simulation and can return to Chinese', () => {
  const source = read('src/index.html');
  const en = englishAirportPage(source);
  assert.match(source, /lang="zh-CN"/);
  assert.match(source, /href="\/en\/" lang="en"/);
  assert.match(en, /<html lang="en">/);
  assert.match(en, /href="\/en\/focus\/"/);
  assert.match(en, /href="\/" lang="zh-CN"/);
  assert.match(en, /src="\/app.js"/);
  assert.match(en, /Timetable simulation, not live/);
});
test('Known destination names and snapshot status translate without altering input', () => {
  assert.equal(place('上海虹桥'), 'Shanghai Hongqiao');
  assert.equal(place('深圳宝安'), "Shenzhen Bao'an");
  assert.equal(place('香港西九龙'), 'Hong Kong West Kowloon');
  assert.equal(place('广州白云', false), '广州白云');
  assert.equal(localized('正在登机'), 'Boarding');
});
test('Focus English and Chinese keep the same timer module on the same origin', () => {
  const en = read('public/focus/index.en.html');
  const zh = read('public/focus/index.html');
  assert.match(en, /<html lang="en">/);
  assert.match(en, /href="\/focus\/" lang="zh-CN"/);
  assert.match(zh, /href="\/en\/focus\/" lang="en"/);
  assert.match(en, /src="\/focus\/focus.mjs"/);
  assert.match(zh, /src="\/focus\/focus.mjs"/);
  assert.match(en, /not live/);
});

test('Browser preferences use the first supported language and default to English', async () => {
  const { preferredLanguage } = await import('../tools/browser-language.mjs');
  assert.equal(preferredLanguage(['zh-TW', 'en-US']), 'zh');
  assert.equal(preferredLanguage(['en-GB', 'zh-CN']), 'en');
  assert.equal(preferredLanguage(['ja', 'zh-Hant', 'en']), 'zh');
  assert.equal(preferredLanguage(['ja']), 'en');
});

test('Shared URLs contain both languages and defer the app until the locale is chosen', async () => {
  const { browserLanguagePage } = await import('../tools/browser-language.mjs');
  const airport = read('src/index.html');
  for (const [zh, en, module, href] of [
    [airport, englishAirportPage(airport), './app.js', '/focus/'],
    [read('public/focus/index.html'), read('public/focus/index.en.html'), '/focus/focus.mjs', '/']
  ]) {
    const page = browserLanguagePage(zh, en);
    const translated = page.match(/<template id="english-page"[^>]*>([\s\S]*?)<\/template>/)?.[1];
    assert.ok(translated);
    assert.ok(translated.includes('href="' + href + '"'));
    assert.ok(!translated.includes('href="/en/focus/"'));
    assert.equal(page.split('src="' + module + '"').length, 2);
    assert.ok(page.indexOf('navigator.languages') < page.indexOf('src="' + module + '"'));
  }
});

test('Locale setup applies the browser preference, then respects a saved manual choice', async () => {
  const { runInNewContext } = await import('node:vm');
  const { browserLanguagePage } = await import('../tools/browser-language.mjs');
  const airport = read('src/index.html');
  const page = browserLanguagePage(airport, englishAirportPage(airport));
  const script = page.match(/<script>([\s\S]*?)<\/script>/)[1];
  const memory = new Map();
  const run = (browser, path) => {
    const url = 'https://tinyhongqiao.vercel.app' + path;
    const doc = { documentElement: { lang: 'zh-CN' }, body: { replaceChildren() {} } };
    const template = { dataset: { title: 'Tiny Hongqiao', description: 'English description' }, content: {}, remove() {} };
    let click, destination;
    const toggle = { removeAttribute() {}, addEventListener(_, cb) { click = cb; } };
    doc.getElementById = () => template;
    doc.querySelector = selector => selector.startsWith('meta') ? {} : toggle;
    runInNewContext(script, {
      URL, document: doc, navigator: { languages: [browser] },
      location: { href: url, reload() { destination = url; }, replace(value) { destination = value; } },
      localStorage: { getItem: key => memory.get(key), setItem: (key, value) => memory.set(key, value) }
    });
    return { lang: doc.documentElement.lang, toggle: () => { click({ button: 0, preventDefault() {} }); return destination; } };
  };
  assert.equal(run('zh-CN', '/').lang, 'zh-CN');
  assert.equal(run('en-GB', '/focus/').lang, 'en');
  assert.equal(run('en-GB', '/focus/#start').toggle(), 'https://tinyhongqiao.vercel.app/focus/#start');
  assert.equal(run('en-GB', '/').lang, 'zh-CN');
  assert.equal(run('en-GB', '/?lang=en').lang, 'en');
  assert.equal(run('en-GB', '/').toggle(), 'https://tinyhongqiao.vercel.app/');
  assert.equal(run('zh-CN', '/focus/').lang, 'en');
});
