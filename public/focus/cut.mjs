// Edit the time of the original 3D track; do not generate new positions.
export const PUSH_SECONDS=300;
export function cutFor(data,lift){
  const runs=[];
  for(const f of data.frames){
    if(f[0]>=lift||data.phases[f[1]]==='climb')break;
    if(runs.at(-1)?.phase!==data.phases[f[1]])runs.push({phase:data.phases[f[1]], start:f[0]});
  }
  for(let i=0;i<runs.length;i++)runs[i].end=runs[i+1]?.start??lift;
  const last=runs.findIndex(r=>r.phase==='lineup');
  if(runs[0]?.phase!=='push'||last<1||!runs.some(r=>r.phase==='roll'))throw new Error('Incomplete push story');
  const desired=runs.map((r,i)=>i>=last?r.end-r.start:r.phase==='push'?28:r.phase==='start'?4:r.phase==='hold'?Math.min(9,r.end-r.start):0);
  const left=PUSH_SECONDS-desired.reduce((a,b)=>a+b,0);
  const moving=runs.reduce((n,r,i)=>n+(desired[i]?0:r.end-r.start),0);
  if(left<=0||moving<=0)throw new Error('Invalid cut length');
  const cuts=[[0,0]];
  runs.forEach((r,i)=>{
    const d=desired[i]||left*(r.end-r.start)/moving;
    const start=cuts.at(-1)[0];
    if(i===0&&r.end>16)cuts.push([6,16]);
    cuts.push([start+d,r.end]);
  });
  cuts[cuts.length-1]=[PUSH_SECONDS,lift];
  return cuts;
}
export function sourceTime(cuts,t){
  if(!cuts)return t;
  if(t>=PUSH_SECONDS)return cuts.at(-1)[1]+t-PUSH_SECONDS;
  if(t<=0)return 0;
  const i=cuts.findIndex(a=>a[0]>t);
  const [x,y]=cuts[i-1], [xx,yy]=cuts[i];
  return y+(t-x)*(yy-y)/(xx-x);
}
export function trafficAt(data,at){
  const rows=data.nearby;
  if(!rows?.length)return null;
  let lo=0,hi=rows.length;
  while(lo<hi){const mid=(lo+hi)>>1;if(rows[mid][0]<=at)lo=mid+1;else hi=mid;}
  const a=rows[lo-1],b=rows[lo];
  if(!a||at-a[0]>1.5)return null;
  const model=data.traffic[a[1]];
  if(!model)return null;
  const frac=b?.[1]===a[1]&&b[0]-a[0]<1.6?(at-a[0])/(b[0]-a[0]):0;
  const tau=2*Math.PI;
  const values=a.slice(2).map((v,i)=>{
    if(!frac)return v;
    let d=b[i+2]-v;if(i===3)d-=Math.round(d/tau)*tau;
    return v+d*frac;
  });
  return {model, values};
}
