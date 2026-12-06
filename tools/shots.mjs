import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal'] });
const pg = await b.newPage(); await pg.setViewport({ width: 1440, height: 900 });
const errs = []; pg.on('pageerror', e => errs.push(e.message)); pg.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
await pg.goto('http://127.0.0.1:8765/', { waitUntil: 'load' });
await pg.waitForFunction(() => window.__thq);
await new Promise(r => setTimeout(r, 1500));
const shots = JSON.parse(process.argv[2]);
for (const [name, js, wait] of shots) {
  const r = await pg.evaluate(js); if (r) console.log(name, JSON.stringify(r));
  await new Promise(res => setTimeout(res, wait ?? 1500));
  await pg.screenshot({ path: `shots/${name}.png` });
}
console.log(errs.join('\n'));
await b.close();
