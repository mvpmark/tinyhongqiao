// end-to-end smoke test of the rail features (key shortcuts, picking, TV mode); usage: node tools/e2e.mjs [url]
import puppeteer from 'puppeteer-core';
const url = process.argv[2] || 'http://127.0.0.1:8765/';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--window-size=1440,900'] });
const pg = await b.newPage(); await pg.setViewport({ width: 1440, height: 900 });
const errs = [];
pg.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
pg.on('pageerror', e => errs.push('PAGEERR ' + e.message));
await pg.goto(url, { waitUntil: 'load' });
await pg.waitForFunction(() => window.__thq, { timeout: 60000 });
await new Promise(r => setTimeout(r, 2500));
const wait = ms => new Promise(r => setTimeout(r, ms));
const dist = () => pg.evaluate(() => { const q = window.__thq; return Math.round(Math.hypot(q.camera.position.x - -1700, q.camera.position.y, q.camera.position.z - 150)); });
const ok = (name, cond, extra = '') => console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : ''));

const d0 = await dist();
await pg.keyboard.press('t'); await wait(2200);
const d1 = await dist(); ok("key 't' flies to the station", d1 < 1300 && d1 < d0, `${d0} -> ${d1}`);
await pg.keyboard.press('h'); await wait(2200);
const d2 = await dist(); ok("key 'h' flies home", d2 > 2500, `${d2}`);

// picking a standing train by clicking its centre
await pg.keyboard.press('t'); await wait(2200);
const pt = await pg.evaluate(() => {
  const q = window.__thq, f = q.fleet; let best = null;
  for (let i = 0; i < f.n; i++) {
    const it = f.items[i]; if (it.phase !== 2) continue;
    const v = { x: it.x, y: 3, z: it.z }; const p = new q.camera.position.constructor(v.x, v.y, v.z).project(q.camera);
    const sx = (p.x * .5 + .5) * innerWidth, sy = (-p.y * .5 + .5) * innerHeight;
    if (sx > 420 && sx < innerWidth - 420 && sy > 120 && sy < innerHeight - 140 && (!best || Math.abs(sx - innerWidth / 2) < Math.abs(best.sx - innerWidth / 2))) best = { sx, sy, code: it.svc.code };
  }
  return best;
});
if (pt) {
  await pg.mouse.click(pt.sx, pt.sy); await wait(600);
  const card = await pg.evaluate(() => ({ disp: document.getElementById('card').style.display, title: document.querySelector('#card')?.innerText.slice(0, 20) }));
  ok('click picks a train', card.disp === 'block' && card.title.includes(pt.code), JSON.stringify({ want: pt.code, got: card.title }));
  await pg.evaluate(() => document.querySelector('#card .x, #card .close, #card [data-x]')?.click());
} else ok('click picks a train', false, 'no train on screen');

// TV mode alternates between trains and aircraft
await pg.evaluate(() => { document.querySelector('#spd').children[2].click(); });
await pg.evaluate(() => document.querySelector('#mode').children[0].click());
const seen = new Set();
for (let i = 0; i < 50; i++) {
  await wait(1500);
  const k = await pg.evaluate(() => { const c = document.getElementById('card'); if (c.style.display === 'none') return '-'; return /\d+ 辆编组/.test(c.innerText) ? 'train' : 'plane'; });
  seen.add(k);
  if (seen.has('train') && seen.has('plane')) break;
}
ok('TV mode shows both trains and aircraft', seen.has('train') && seen.has('plane'), [...seen].join(','));
console.log('errors:', errs.length ? errs.slice(0, 5).join(' | ') : 'none');
await b.close();
