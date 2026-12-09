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
