import fs from 'fs'; import puppeteer from 'puppeteer-core';
const d=JSON.parse(fs.readFileSync('src/data/osm.json','utf8'));
const [vx0,vx1,vz0,vz1]=JSON.parse(process.argv[2]); const out=process.argv[3]||'rail';
const S=+process.argv[4]||1; const W=(vx1-vx0)*S,H=(vz1-vz0)*S;
const P=a=>a.map(p=>`${((p[0]-vx0)*S).toFixed(1)},${((p[1]-vz0)*S).toFixed(1)}`).join(' ');
const col={'沪昆高速线':'#d33','京沪高铁':'#06c','沪宁城际虹桥联络线':'#0a8','沪苏湖高速线':'#c60','虹高动车A线':'#909','虹高动车B线':'#909','虹高动车C线':'#909','虹高动车D线':'#909','虹综动车A线':'#a07','虹综动车B线':'#a07','虹桥综高北线':'#a07','市域铁机场联络线':'#088','嘉闵线':'#880','沪昆线':'#c0c','虹七线':'#555','七宝北线':'#555','101专线':'#555','申昆路A入场线':'#999','申昆路B出场线':'#999','上海示范区线':'#999'};
let s=`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" style="background:#efece6">`;
for(const b of d.buildings) s+=`<polygon points="${P(b.ring)}" fill="#cfc9c0"/>`;
for(const r of d.roads) s+=`<polyline points="${P(r.p)}" fill="none" stroke="#fff" stroke-width="${({motorway:14,trunk:12,primary:9,secondary:7}[r.highway]||3)*S}"/>`;
for(const b of d.terminals) s+=`<polygon points="${P(b.ring)}" fill="#fff" stroke="#999"/>`;
for(const p of d.platforms) s+=`<polygon points="${P(p.ring)}" fill="#f2c94c" stroke="#a80" stroke-width="0.5"/>`;
let lab='';
for(const r of d.rail){const c=col[r.name]||(/虹桥站/.test(r.name)?'#222':'#777'); s+=`<polyline points="${P(r.p)}" fill="none" stroke="${c}" stroke-width="${1.4*Math.max(S,1)}"/>`; if(r.name){const m=r.p[Math.floor(r.p.length/2)]; lab+=`<text x="${(m[0]-vx0)*S}" y="${(m[1]-vz0)*S}" font-size="${9}" fill="${c}">${r.name.replace('上海虹桥站','')}</text>`;}}
for(const r of d.rail.filter(r=>r.railway==='subway')) s+=`<polyline points="${P(r.p)}" fill="none" stroke="#c00" stroke-dasharray="4 3"/>`;
s+=lab;
for(const p of d.platforms){const m=p.ring[0]; s+=`<text x="${(m[0]-vx0)*S}" y="${(m[1]-vz0)*S-2}" font-size="9" fill="#a00">${p.tags.ref||''}</text>`;}
s+='</svg>';
const b=await puppeteer.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:'new'});
const pg=await b.newPage(); await pg.setViewport({width:Math.ceil(W),height:Math.ceil(H)});
await pg.setContent(`<html><body style="margin:0">${s}</body></html>`); await pg.screenshot({path:'shots/'+out+'.png'});
await b.close();
