// Procedural liveries. Fuselage canvas: u = metres from nose tip, v = angle around the
// section (v=0 belly, .25 starboard, .5 crown, .75 port). Coordinates passed to the painters
// are (z metres from nose, d metres measured along the skin down from the crown).
export const AIRLINES = {
  MU: { zh: '中国东方航空', en: 'CHINA EASTERN', text: '#16357f', fin: 'mu', eng: '#ffffff' },
  FM: { zh: '上海航空', en: 'SHANGHAI AIRLINES', text: '#c8102e', fin: 'fm', eng: '#ffffff', tailTop: '#c8102e' },
  '9C': { zh: '春秋航空', en: 'SPRING AIRLINES', text: '#17924a', fin: '9c', eng: '#17924a', tailTop: '#17924a' },
  HO: { zh: '吉祥航空', en: 'JUNEYAO AIR', text: '#6b1d3c', fin: 'ho', eng: '#6b1d3c', swoosh: ['#6b1d3c', '#c9a24a'] },
  CA: { zh: '中国国际航空公司', en: 'AIR CHINA', text: '#1a1d24', fin: 'ca', eng: '#ffffff', belly: '#cfd3d8' },
  CZ: { zh: '中国南方航空', en: 'CHINA SOUTHERN', text: '#0b5aa8', fin: 'cz', eng: '#0b5aa8', cheat: '#0b5aa8' },
  MF: { zh: '厦门航空', en: 'XIAMENAIR', text: '#1b4e9c', fin: 'mf', eng: '#1b4e9c', belly: '#1b4e9c', bellyK: -0.18, tailTop: '#1b4e9c' },
  SC: { zh: '山东航空', en: 'SHANDONG AIRLINES', text: '#c8102e', fin: 'sc', eng: '#ffffff', cheat: '#c8102e' },
  HX: { zh: '香港航空', en: 'HONG KONG AIRLINES', text: '#5e1a50', fin: 'hx', eng: '#5e1a50', tailTop: '#5e1a50' },
  ZH: { zh: '深圳航空', en: 'SHENZHEN AIRLINES', text: '#c8102e', fin: 'zh', eng: '#c8102e' },
  HU: { zh: '海南航空', en: 'HAINAN AIRLINES', text: '#c8102e', fin: 'hu', eng: '#c8102e', tailTop: '#c8102e' },
  TV: { zh: '西藏航空', en: 'TIBET AIRLINES', text: '#0f6e74', fin: 'tv', eng: '#0f6e74', tailTop: '#0f6e74' },
  OZ: { zh: '韩亚航空', en: 'ASIANA AIRLINES', text: '#5a5450', fin: 'oz', eng: '#d8d2c4', base: '#e7e3da' },
  BR: { zh: '长荣航空', en: 'EVA AIR', text: '#1f5a3c', fin: 'br', eng: '#1f5a3c', belly: '#1f5a3c', bellyK: -0.12, cheat2: '#e98a1b' },
  KN: { zh: '中国联合航空', en: 'CHINA UNITED', text: '#1d4f91', fin: 'kn', eng: '#ffffff', cheat: '#d52b1e' },
  _: { zh: '', en: '', text: '#333', fin: '_', eng: '#e8e8e8' },
};
export const AIRLINE_NAMES = { MU: '东方航空', FM: '上海航空', '9C': '春秋航空', HO: '吉祥航空', CA: '中国国航', CZ: '南方航空', MF: '厦门航空', SC: '山东航空', HX: '香港航空', ZH: '深圳航空', HU: '海南航空', TV: '西藏航空', OZ: '韩亚航空', BR: '长荣航空', KN: '中国联航' };

const FONT_ZH = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans CJK SC","Source Han Sans SC",sans-serif';
const FONT_EN = '"Helvetica Neue",Helvetica,Arial,sans-serif';
const H = 512, PPM = 34;

function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed) { let s = seed || 1; return () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x6d2b79f5 | 0) >>> 0) / 4294967296; }

function canvasFor(T) {
  const c = document.createElement('canvas'); c.width = Math.min(2400, Math.round(T.L * PPM)); c.height = H; return c;
}
function frame(c, T) {
  const x = c.getContext('2d'); const ppu = c.width / T.L, ppv = H / (2 * Math.PI * T.R);
  return {
    x, ppu, ppv, R: T.R, L: T.L,
    port() { x.setTransform(ppu, 0, 0, ppv, 0, H / 2); },
    stbdMirror() { x.setTransform(ppu, 0, 0, -ppv, 0, H / 2); },
    stbdRot(cz) { x.setTransform(-ppu, 0, 0, -ppv, 2 * cz * ppu, H / 2); },
    both(fn) { this.port(); fn(); this.stbdMirror(); fn(); x.setTransform(1, 0, 0, 1, 0, 0); },
    bothText(cz, fn) { this.port(); fn(); this.stbdRot(cz); fn(); x.setTransform(1, 0, 0, 1, 0, 0); },
    d(k) { return T.R * Math.acos(Math.max(-1, Math.min(1, k))); },
  };
}

function rrect(x, a, b, w, h, r) { x.beginPath(); x.roundRect ? x.roundRect(a, b, w, h, r) : x.rect(a, b, w, h); }

function cabinLayout(T) {
  const wide = T.R > 2.5;
  const doors = [T.nose + 0.25];
  if (wide) doors.push(T.wing.le - 3.5, T.wing.le + T.wing.c0 + 2.2, T.L - T.tail + 0.4);
  else { doors.push(T.L - T.tail + 0.2); }
  const exits = wide ? [] : (T.L > 42 ? [T.wing.le - 4.5, T.wing.le + 0.8, T.wing.le + 7.6] : [T.wing.le + 0.8, T.wing.le + 1.7]);
  const from = doors[0] + 1.6, to = doors[doors.length - 1] - 0.9;
  const wins = [];
  for (let z = from; z < to; z += 0.53) {
    if (doors.some(dz => Math.abs(z - dz - 0.42) < 1.0) || exits.some(e => Math.abs(z - e) < 0.45)) continue;
    wins.push(z);
  }
  return { doors, exits, wins };
}
function drawWindows(f, T, col, glow = false) {
  const x = f.x, lay = cabinLayout(T), d0 = f.d(0.27), wh = 0.34, ww = 0.24;
  f.both(() => {
    x.fillStyle = col;
    for (const z of lay.wins) { rrect(x, z - ww / 2, d0 - wh / 2, ww, wh, 0.09); x.fill(); }
    if (glow) return;
    x.strokeStyle = 'rgba(70,78,90,0.55)'; x.lineWidth = 0.035;
    for (const z of lay.doors) { rrect(x, z, f.d(0.55), 0.82, f.d(-0.42) - f.d(0.55), 0.12); x.stroke(); x.fillStyle = 'rgba(40,48,60,0.55)'; rrect(x, z + 0.3, d0 - 0.15, 0.22, 0.3, 0.08); x.fill(); x.fillStyle = col; }
    for (const z of lay.exits) { rrect(x, z - 0.3, f.d(0.48), 0.6, f.d(-0.05) - f.d(0.48), 0.1); x.stroke(); }
    // cockpit glazing
    x.fillStyle = '#1b222d';
    const n = T.nose, R = T.R;
    const panes = [[0.6, 0.705, 0.30, 0.64], [0.715, 0.8, 0.33, 0.67], [0.81, 0.885, 0.39, 0.69], [0.895, 0.94, 0.45, 0.66]];
    for (const [a, b, c0, c1] of panes) { x.beginPath(); x.moveTo(a * n, c0 * R + 0.06); x.lineTo(b * n, c0 * R); x.lineTo(b * n, c1 * R); x.lineTo(a * n, c1 * R + 0.1); x.closePath(); x.fill(); }
    x.beginPath(); x.moveTo(0.6 * n, 0.30 * R + 0.06); x.lineTo(0.56 * n, 0.02); x.lineTo(0.6 * n + 0.1, 0.02); x.closePath(); x.fill();
  });
}
export function windowMask(T) {
  const c = canvasFor(T); const f = frame(c, T); f.x.fillStyle = '#000'; f.x.fillRect(0, 0, c.width, H);
  drawWindows(f, T, '#ffffff', true); return c;
}

function fitText(x, txt, font, hM, maxW) {
  x.font = `${font.bold || 600} 100px ${font.fam}`;
  const w = x.measureText(txt).width / 100 * hM * 1.25;
  return Math.min(1, maxW / w);
}
// draw text whose cap height ≈ hM metres, left-aligned at z (port-side metres)
function title(f, txt, z, dMid, hM, color, fam, bold = 600, maxW = 99) {
  if (!txt) return 0;
  const x = f.x; x.font = `${bold} 100px ${fam}`;
  const s = hM / 100 * 1.25;
  const w = x.measureText(txt).width * s; const k = Math.min(1, maxW / w);
  const cz = z + w * k / 2;
  f.bothText(cz, () => {
    x.save(); x.translate(z, dMid); x.scale(s * k, s); x.fillStyle = color; x.textBaseline = 'middle'; x.fillText(txt, 0, 0); x.restore();
  });
  return w * k;
}

const SPECIAL = [
  [/云锦/, 'yunjin'], [/中国红/, 'red'], [/天合/, 'skyteam'], [/进口博览/, 'ciie'], [/天翼云/, 'cloud'],
  [/玩具总动员/, 'toy'], [/花见|百年吉祥/, 'flower'], [/四川|甘肃|山东|正雅/, 'scenic'], [/世界技能/, 'skills'], [/100th/, 'hundred'],
];
export function specialKind(desc) { if (!desc) return null; for (const [re, k] of SPECIAL) if (re.test(desc)) return k; return 'scenic'; }

export function paintLivery(T, al, special, reg) {
  const A = AIRLINES[al] || AIRLINES._; const c = canvasFor(T); const f = frame(c, T); const x = f.x; const R = T.R, L = T.L;
  const sk = specialKind(special);
  x.fillStyle = sk === 'skyteam' ? '#cfd3d8' : (A.base || '#f7f7f5'); x.fillRect(0, 0, c.width, H);
  // soft panel shading so the white body reads as metal, not paper
  const gr = x.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, 'rgba(150,155,165,0.22)'); gr.addColorStop(0.18, 'rgba(0,0,0,0)'); gr.addColorStop(0.82, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(150,155,165,0.22)');
  x.fillStyle = gr; x.fillRect(0, 0, c.width, H);
  if (A.belly) f.both(() => { x.fillStyle = A.belly; x.fillRect(0, f.d(A.bellyK ?? -0.42), L, 99); });
  if (A.cheat) f.both(() => { x.fillStyle = A.cheat; x.fillRect(T.nose * 0.9, f.d(-0.02), L - T.nose * 0.9 - T.tail * 0.4, 0.16); });
  if (A.cheat2) f.both(() => { x.fillStyle = A.cheat2; x.fillRect(T.nose * 0.7, f.d(A.bellyK ?? -0.12) - 0.18, L, 0.12); });
  if (A.swoosh) f.both(() => {
    const z0 = L - T.tail - 6;
    x.fillStyle = A.swoosh[0]; x.beginPath(); x.moveTo(z0, f.d(-0.95)); x.bezierCurveTo(z0 + 6, f.d(-0.2), L - 6, f.d(0.6), L, 0); x.lineTo(L, 99); x.lineTo(z0, 99); x.fill();
    x.fillStyle = A.swoosh[1]; x.beginPath(); x.moveTo(z0 + 1.2, f.d(-0.95)); x.bezierCurveTo(z0 + 6.5, f.d(-0.35), L - 6, f.d(0.35), L, f.d(0.2)); x.lineTo(L, f.d(0.1)); x.bezierCurveTo(L - 6, f.d(0.5), z0 + 6, f.d(-0.2), z0 + 0.4, f.d(-0.95)); x.fill();
  });
  if (A.tailTop) f.both(() => {
    const z0 = L - T.vt.back - 2.5;
    x.fillStyle = A.tailTop; x.beginPath(); x.moveTo(z0, -0.1); x.bezierCurveTo(z0 + 3, -0.1, z0 + 4, f.d(0.55), L, f.d(0.3)); x.lineTo(L, -0.1); x.fill();
  });
  // special artwork goes under the windows/titles
  if (sk) paintSpecial(f, T, sk, special, reg);
  drawWindows(f, T, '#26303c');
  // titles
  const zt = T.nose + 1.7, dT = f.d(0.6), maxW = Math.max(6, T.wing.le - zt - 0.5);
  if (sk === 'skyteam') {
    const w = title(f, 'SKYTEAM', zt, dT - 0.05, 1.05, '#0b1f4f', FONT_EN, 700, L * 0.5);
    title(f, A.zh, zt + w + 0.8, dT, 0.55, A.text, FONT_ZH, 600, 8);
  } else if (sk === 'yunjin') {
    const w = title(f, A.zh, zt, dT, 0.85, A.text, FONT_ZH, 600, maxW * 0.62);
    const w2 = title(f, A.en, zt + w + 0.6, dT + 0.05, 0.62, A.text, FONT_EN, 700, maxW * 0.5);
    title(f, '云锦东方', Math.max(T.wing.le + 1, zt + w + w2 + 2.4), f.d(0.62), 0.6, '#1d4fa0', FONT_ZH, 500, 5);
  } else {
    const w = title(f, A.zh, zt, dT, A.zh.length > 5 ? 0.82 : 0.95, A.text, FONT_ZH, 600, maxW * 0.62);
    title(f, A.en, zt + w + 0.6, dT + 0.05, 0.62, A.text, FONT_EN, 700, Math.max(4, L * 0.62 - zt - w));
  }
  if (sk && !['skyteam', 'yunjin'].includes(sk)) title(f, special.replace(/^中国东方航空-|^春秋航空-/, ''), T.wing.le + T.wing.c0 * 0.4, f.d(0.62), 0.5, sk === 'red' ? '#c8102e' : '#334', FONT_ZH, 500, 7);
  // registration
  const regTxt = reg ? reg.replace(/^B(?!-)/, 'B-') : '';
  if (regTxt) title(f, regTxt, L - T.tail + 1.2, f.d(0.34), 0.42, '#333a44', FONT_EN, 600, 4);
  // nose cone slightly darker radome seam + tail cone
  f.both(() => { x.fillStyle = 'rgba(120,125,135,0.25)'; x.fillRect(T.nose * 0.35, 0, 0.05, 99); x.fillStyle = 'rgba(160,165,170,0.6)'; x.fillRect(L - 0.7, 0, 0.7, 99); });
  return c;
}

function paintSpecial(f, T, sk, desc, reg) {
  const x = f.x, L = T.L, n = T.nose, r = rng(hash(desc + reg));
  if (sk === 'yunjin') {
    // 云锦: blue brocade florals sweeping up from the lower forward fuselage
    f.both(() => {
      for (let i = 0; i < 90; i++) {
        const z = n * 0.6 + r() * (T.wing.le - n * 0.2), dd = f.d(-0.15 - r() * 0.85 + Math.max(0, (z - n) / 25) * 0.4);
        const rad = 0.22 + r() * 0.5; const hue = ['#1d4fa0', '#2f6cc0', '#6d9be0', '#0f2f6b', '#a9c4ee'][Math.floor(r() * 5)];
        x.fillStyle = hue; x.globalAlpha = 0.85;
        for (let p = 0; p < 6; p++) { const a = p / 6 * Math.PI * 2 + r(); x.beginPath(); x.ellipse(z + Math.cos(a) * rad * 0.7, dd + Math.sin(a) * rad * 0.7, rad * 0.55, rad * 0.25, a, 0, Math.PI * 2); x.fill(); }
        x.fillStyle = '#f3f6fb'; x.beginPath(); x.arc(z, dd, rad * 0.22, 0, 7); x.fill();
      }
      x.globalAlpha = 1;
    });
  } else if (sk === 'red') {
    f.both(() => {
      const g = x.createLinearGradient(0, 0, L * 0.6, 0); g.addColorStop(0, '#b3001b'); g.addColorStop(1, '#e8432f');
      x.fillStyle = g;
      x.beginPath(); x.moveTo(n * 0.5, f.d(-0.98)); x.bezierCurveTo(L * 0.18, f.d(-0.2), L * 0.32, f.d(-0.75), L * 0.55, f.d(0.15));
      x.bezierCurveTo(L * 0.42, f.d(-0.55), L * 0.25, f.d(-0.05), n * 0.9, f.d(-0.98)); x.fill();
      x.strokeStyle = '#f5c242'; x.lineWidth = 0.12;
      for (let i = 0; i < 3; i++) { x.beginPath(); x.moveTo(n + i * 0.6, f.d(-0.95)); x.bezierCurveTo(L * 0.2, f.d(-0.3 + i * 0.1), L * 0.35, f.d(-0.7), L * 0.5 + i, f.d(0.05)); x.stroke(); }
    });
  } else if (sk === 'skyteam') {
    // body already silver
  } else if (sk === 'ciie') {
    f.both(() => { for (const [c, o] of [['#1c4fa1', 0], ['#e6343b', 0.7], ['#f4b223', 1.3]]) { x.fillStyle = c; x.beginPath(); x.moveTo(L * 0.35 + o, f.d(-1)); x.bezierCurveTo(L * 0.55, f.d(-0.2), L * 0.7, f.d(0.6), L * 0.95, f.d(0.95)); x.lineTo(L * 0.95, f.d(0.75)); x.bezierCurveTo(L * 0.7, f.d(0.3), L * 0.6, f.d(-0.4), L * 0.4 + o, f.d(-1)); x.fill(); } });
  } else if (sk === 'cloud') {
    f.both(() => { for (let i = 0; i < 40; i++) { x.fillStyle = `rgba(${40 + r() * 40},${120 + r() * 60},${220},${0.25 + r() * 0.35})`; x.beginPath(); x.arc(L * (0.25 + r() * 0.6), f.d(-0.2 - r() * 0.8), 0.6 + r() * 1.4, 0, 7); x.fill(); } });
  } else {
    // generic themed art: hashed palette of flowing ribbons and blossoms
    const pals = { toy: ['#2f7de1', '#f2c230', '#e8413c', '#4fb34a', '#8f55c9'], flower: ['#e66fa0', '#f6b3c8', '#c9a24a', '#6b1d3c'], skills: ['#00a0e9', '#e4007f', '#fff100', '#00a650'], hundred: ['#1b4e9c', '#3d8fd6', '#c9a24a'], scenic: ['#e8572f', '#f3a13a', '#2f9e8f', '#3f6fb5', '#9b4dab'] };
    const P = pals[sk] || pals.scenic;
    f.both(() => {
      for (let i = 0; i < 5; i++) {
        x.fillStyle = P[i % P.length]; x.globalAlpha = 0.9; const z0 = L * (0.18 + r() * 0.45);
        x.beginPath(); x.moveTo(z0, f.d(-1)); x.bezierCurveTo(z0 + 4 + r() * 6, f.d(-0.3 + r() * 0.3), z0 + 6 + r() * 8, f.d(-0.7), z0 + 10 + r() * 8, f.d(-0.05 + r() * 0.2));
        x.bezierCurveTo(z0 + 8, f.d(-0.6), z0 + 4, f.d(-0.4), z0 + 1.5, f.d(-1)); x.fill();
      }
      for (let i = 0; i < 26; i++) { x.fillStyle = P[Math.floor(r() * P.length)]; x.beginPath(); x.arc(L * (0.15 + r() * 0.7), f.d(-0.35 - r() * 0.6), 0.25 + r() * 0.55, 0, 7); x.fill(); }
      x.globalAlpha = 1;
    });
  }
}

// ---------------- fins ----------------
export function paintFin(meta, al, special) {
  const S = 512; const c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d');
  const A = AIRLINES[al] || AIRLINES._; const sk = specialKind(special);
  const px = S / (meta.zmax - meta.zmin), py = S / meta.h;
  const P = (cf, hf) => { const le = meta.zmin + hf * meta.h * meta.tw, ch = meta.c0 + (meta.ct - meta.c0) * hf; return [(le + cf * ch - meta.zmin) * px, (1 - hf) * S]; };
  const chordAt = hf => meta.c0 + (meta.ct - meta.c0) * hf;
  const logo = (cf, hf, fn) => { const [X, Y] = P(cf, hf); x.save(); x.setTransform(px, 0, 0, py, X, Y); fn(chordAt(hf)); x.restore(); };
  const fill = col => { x.fillStyle = col; x.fillRect(0, 0, S, S); };
  const kind = sk === 'skyteam' ? 'skyteam' : A.fin;
  switch (kind) {
    case 'mu': fill('#f7f7f5'); logo(0.52, 0.55, ch => { const r = ch * 0.36; x.fillStyle = '#c8102e'; x.beginPath(); x.arc(0, 0, r, Math.PI, 0); x.fill(); x.fillStyle = '#16357f'; x.beginPath(); x.arc(0, 0, r, 0, Math.PI); x.fill();
      x.strokeStyle = '#fff'; x.lineCap = 'round'; x.lineWidth = r * 0.2; x.beginPath(); x.moveTo(-r * 0.85, r * 0.3); x.bezierCurveTo(-r * 0.3, -r * 0.4, r * 0.25, r * 0.4, r * 0.9, -r * 0.35); x.stroke();
      x.lineWidth = r * 0.1; x.beginPath(); x.moveTo(r * 0.2, r * 0.05); x.lineTo(r * 0.75, r * 0.45); x.stroke(); }); break;
    case 'fm': fill('#c8102e'); logo(0.5, 0.55, ch => { const r = ch * 0.34; x.strokeStyle = '#fff'; x.lineWidth = r * 0.12; x.beginPath(); x.arc(0, 0, r, 0, 7); x.stroke();
      x.fillStyle = '#fff'; x.beginPath(); x.moveTo(-r * 0.7, r * 0.3); x.quadraticCurveTo(0, -r * 0.9, r * 0.75, -r * 0.5); x.quadraticCurveTo(0, -r * 0.35, -r * 0.4, r * 0.45); x.fill(); }); break;
    case '9c': fill('#17924a'); logo(0.5, 0.52, ch => { const r = ch * 0.34; x.strokeStyle = '#fff'; x.lineWidth = r * 0.16; x.lineCap = 'round'; for (let i = 0; i < 3; i++) { x.beginPath(); x.arc(0, -r * 0.45 + i * r * 0.45, r * 0.5, Math.PI * (0.9 + (i % 2) * 1), Math.PI * (1.9 + (i % 2) * 1)); x.stroke(); } }); break;
    case 'ho': { fill('#6b1d3c'); x.fillStyle = '#c9a24a'; const a = P(0, 0.0), b = P(1, 0.0), cc = P(0, 0.45); x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0] * 0.55, b[1]); x.lineTo(cc[0], cc[1]); x.fill();
      logo(0.55, 0.62, ch => { const r = ch * 0.28; x.fillStyle = '#e2c17a'; for (let i = 0; i < 5; i++) { x.save(); x.rotate(i / 5 * Math.PI * 2); x.beginPath(); x.ellipse(0, -r * 0.55, r * 0.28, r * 0.55, 0, 0, 7); x.fill(); x.restore(); } }); break; }
    case 'ca': fill('#f7f7f5'); logo(0.52, 0.55, ch => { const r = ch * 0.34; x.strokeStyle = '#d0202e'; x.lineWidth = r * 0.1; x.beginPath(); x.arc(0, 0, r, 0, 7); x.stroke();
      x.fillStyle = '#d0202e'; x.beginPath(); x.moveTo(-r * 0.5, r * 0.6); x.bezierCurveTo(-r * 0.9, -r * 0.3, r * 0.2, -r * 0.9, r * 0.55, -r * 0.4); x.bezierCurveTo(0, -r * 0.4, -r * 0.4, 0, -r * 0.1, r * 0.6); x.fill(); x.beginPath(); x.arc(r * 0.25, -r * 0.1, r * 0.16, 0, 7); x.fill(); }); break;
    case 'cz': fill('#0b5aa8'); logo(0.52, 0.55, ch => { const r = ch * 0.34; x.fillStyle = '#e5243b'; for (let i = 0; i < 6; i++) { x.save(); x.rotate(i / 6 * Math.PI * 2); x.beginPath(); x.ellipse(0, -r * 0.5, r * 0.22, r * 0.5, 0, 0, 7); x.fill(); x.restore(); } x.fillStyle = '#0b5aa8'; x.beginPath(); x.arc(0, 0, r * 0.13, 0, 7); x.fill(); }); break;
    case 'mf': fill('#1b4e9c'); logo(0.5, 0.55, ch => { const r = ch * 0.4; x.fillStyle = '#fff'; x.beginPath(); x.moveTo(-r, r * 0.2); x.quadraticCurveTo(-r * 0.2, -r * 0.7, r * 0.9, -r * 0.6); x.quadraticCurveTo(0, -r * 0.3, -r * 0.6, r * 0.35); x.fill();
      x.beginPath(); x.moveTo(-r * 0.5, r * 0.45); x.quadraticCurveTo(r * 0.2, -r * 0.1, r * 0.8, r * 0.0); x.quadraticCurveTo(r * 0.1, r * 0.15, -r * 0.3, r * 0.6); x.fill(); }); break;
    case 'sc': { fill('#f7f7f5'); const g = x.createLinearGradient(0, S, S, 0); g.addColorStop(0, '#c8102e'); g.addColorStop(0.55, '#c8102e'); g.addColorStop(0.56, '#1d4f91'); g.addColorStop(0.62, '#1d4f91'); g.addColorStop(0.63, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, S, S);
      logo(0.5, 0.42, ch => { const r = ch * 0.28; x.strokeStyle = '#fff'; x.lineWidth = r * 0.16; x.beginPath(); x.arc(0, 0, r, 0, 7); x.stroke(); x.beginPath(); x.moveTo(-r * 0.6, r * 0.3); x.lineTo(0, -r * 0.5); x.lineTo(r * 0.6, r * 0.3); x.stroke(); }); break; }
    case 'hx': { const g = x.createLinearGradient(0, S, 0, 0); g.addColorStop(0, '#3b0f37'); g.addColorStop(1, '#7a2068'); x.fillStyle = g; x.fillRect(0, 0, S, S);
      logo(0.5, 0.55, ch => { const r = ch * 0.3; for (let i = 0; i < 5; i++) { x.save(); x.rotate(i / 5 * Math.PI * 2); x.fillStyle = i % 2 ? '#e33a4a' : '#d4a64a'; x.beginPath(); x.ellipse(r * 0.2, -r * 0.45, r * 0.25, r * 0.52, 0.5, 0, 7); x.fill(); x.restore(); } }); break; }
    case 'zh': fill('#c8102e'); logo(0.52, 0.55, ch => { const r = ch * 0.36; x.fillStyle = '#e8c15a'; x.beginPath(); x.moveTo(-r, r * 0.5); x.quadraticCurveTo(-r * 0.1, -r * 0.2, r, -r * 0.8); x.quadraticCurveTo(r * 0.4, -r * 0.1, r * 0.2, r * 0.6); x.quadraticCurveTo(-r * 0.2, r * 0.2, -r, r * 0.5); x.fill(); }); break;
    case 'hu': { const g = x.createLinearGradient(0, 0, 0, S); g.addColorStop(0, '#c8102e'); g.addColorStop(0.6, '#c8102e'); g.addColorStop(1, '#e0a83a'); x.fillStyle = g; x.fillRect(0, 0, S, S);
      logo(0.5, 0.58, ch => { const r = ch * 0.3; x.fillStyle = '#f2c84b'; x.beginPath(); x.arc(0, 0, r, 0, 7); x.fill(); x.fillStyle = '#c8102e'; x.beginPath(); x.moveTo(-r * 0.6, r * 0.5); x.quadraticCurveTo(0, -r * 1.1, r * 0.65, -r * 0.2); x.quadraticCurveTo(0, -r * 0.3, -r * 0.3, r * 0.6); x.fill(); }); break; }
    case 'tv': { const g = x.createLinearGradient(0, S, S, 0); g.addColorStop(0, '#0f6e74'); g.addColorStop(1, '#2a8fc4'); x.fillStyle = g; x.fillRect(0, 0, S, S);
      logo(0.5, 0.55, ch => { const r = ch * 0.3; x.strokeStyle = '#e6c25a'; x.lineWidth = r * 0.14; x.beginPath(); x.arc(0, 0, r, 0, 7); x.stroke(); x.fillStyle = '#fff'; x.beginPath(); x.moveTo(-r * 0.7, r * 0.2); x.lineTo(0, -r * 0.6); x.lineTo(r * 0.7, r * 0.2); x.lineTo(0, -r * 0.1); x.fill(); }); break; }
    case 'oz': { fill('#e7e3da'); const cols = ['#d52b1e', '#f2a900', '#4f87c5', '#7b5aa6', '#9bb94a', '#9b9188']; cols.forEach((cl, i) => { x.fillStyle = cl; const a = P(-0.1, 0.08 + i * 0.09), b = P(1.2, 0.08 + i * 0.09 + 0.25); x.beginPath(); x.moveTo(a[0] - 40, a[1]); x.lineTo(b[0] + 40, b[1]); x.lineTo(b[0] + 40, b[1] + 20); x.lineTo(a[0] - 40, a[1] + 20); x.fill(); }); break; }
    case 'br': fill('#1f5a3c'); logo(0.5, 0.55, ch => { const r = ch * 0.32; x.strokeStyle = '#e98a1b'; x.lineWidth = r * 0.16; x.beginPath(); x.arc(0, 0, r, 0, 7); x.stroke(); x.fillStyle = '#f1efe6'; x.beginPath(); x.arc(0, 0, r * 0.55, 0, 7); x.fill(); }); break;
    case 'kn': fill('#1d4f91'); logo(0.5, 0.55, ch => { const r = ch * 0.34; x.fillStyle = '#d52b1e'; x.beginPath(); x.moveTo(-r, r * 0.4); x.bezierCurveTo(-r * 0.3, -r * 0.5, r * 0.3, r * 0.3, r, -r * 0.5); x.lineTo(r, -r * 0.2); x.bezierCurveTo(r * 0.3, r * 0.6, -r * 0.3, -r * 0.2, -r, r * 0.7); x.fill(); }); break;
    case 'skyteam': fill('#0b1f4f'); logo(0.5, 0.55, ch => { const r = ch * 0.34; x.strokeStyle = '#4fa3e0'; x.lineWidth = r * 0.12; for (let i = 0; i < 3; i++) { x.beginPath(); x.arc(0, 0, r * (0.4 + i * 0.3), Math.PI * (0.2 + i * 0.3), Math.PI * (1.3 + i * 0.3)); x.stroke(); } }); break;
    default: fill('#7d8c9c');
  }
  // subtle shading toward the root
  const g = x.createLinearGradient(0, 0, 0, S); g.addColorStop(0, 'rgba(255,255,255,0.08)'); g.addColorStop(1, 'rgba(0,0,0,0.1)'); x.fillStyle = g; x.fillRect(0, 0, S, S);
  return c;
}
