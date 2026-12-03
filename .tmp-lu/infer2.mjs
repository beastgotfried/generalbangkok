import { readFileSync } from 'node:fs';
import proj4 from 'proj4';
const toM=proj4('EPSG:4326','EPSG:32647');
const f=JSON.parse(readFileSync('/Users/beastgotfried/project/oss/packages/data/src/sites/bang-rak.json','utf8'));
const btags=new Map();
for(const e of JSON.parse(readFileSync('/Users/beastgotfried/project/oss/data/cache/lu/building.json','utf8')).elements) btags.set(e.type+'/'+e.id,e.tags||{});
const proj=r=>r.map(([lo,la])=>toM.forward([lo,la]));
const a2=r=>{let a=0;for(let i=0;i<r.length;i++){const [xa,ya]=r[i],[xb,yb]=r[(i+1)%r.length];a+=xa*yb-xb*ya;}return Math.abs(a/2);};
const inRing=(p,r)=>{let c=false;for(let i=0,j=r.length-1;i<r.length;j=i++){const [xi,yi]=r[i],[xj,yj]=r[j];if(((yi>p[1])!==(yj>p[1]))&&(p[0]<(xj-xi)*(p[1]-yi)/(yj-yi)+xi))c=!c;}return c;};
const BLANKET='relation/20990598';
const lus=f.landUse.map(u=>{const rings=u.rings.map(proj);return {id:u.id,cls:u.class,rings,area:a2(rings[0])-rings.slice(1).reduce((s,h)=>s+a2(h),0)};});
const blds=f.buildings.map(b=>{const rings=b.rings.map(proj);let a=a2(rings[0]);const t=btags.get(b.id.split('/').slice(0,2).join('/'))||{};
 const cx=rings[0].reduce((s,p)=>s+p[0],0)/rings[0].length, cy=rings[0].reduce((s,p)=>s+p[1],0)/rings[0].length;
 return {...b,rings,area:a,cx,cy,bTag:t.building??'(none)'};});
const med=a=>{const s=[...a].sort((x,y)=>x-y);return s.length?s[Math.floor(s.length/2)]:0;};
const groups={'office/commercial/retail/hotel':/^(office|commercial|retail|hotel)$/,'residential family':/^(apartments|residential|house|terrace)$/,'civic':/^(school|hospital|temple)$/,'industrial':/^(industrial|warehouse)$/,'generic yes/roof':/^(yes|roof|tower|garages|ruins|\(none\))$/};
const out=new Map();
for(const b of blds){
  let best=null,bestA=Infinity;
  for(const lu of lus){ if(lu.id===BLANKET) continue; if(inRing([b.cx,b.cy],lu.rings[0]) && !lu.rings.slice(1).some(h=>inRing([b.cx,b.cy],h))) if(lu.area<bestA){best=lu.cls;bestA=lu.area;} }
  const k=best??'(no polygon)';
  if(!out.has(k)) out.set(k,[]);
  out.get(k).push(b);
}
console.log('building character by containing landuse polygon class (blanket relation/20990598 excluded; centroid test; smallest polygon wins)\n');
for(const [k,v] of [...out.entries()].sort((a,b)=>b[1].length-a[1].length)){
  console.log(`### ${k}  n=${v.length}  median height ${med(v.map(b=>b.heightM)).toFixed(1)} m  median footprint ${med(v.map(b=>b.area)).toFixed(0)} m2  height>=50m: ${v.filter(b=>b.heightM>=50).length}`);
  const m=new Map(); for(const b of v){ let g='other'; for(const [gk,re] of Object.entries(groups)) if(re.test(b.bTag)) g=gk; m.set(g,(m.get(g)||0)+1); }
  for(const [gk,gv] of [...m.entries()].sort((a,b)=>b[1]-a[1])) console.log(`   ${gk.padEnd(32)} ${String(gv).padStart(4)}  ${(100*gv/v.length).toFixed(1)}%`);
  console.log('');
}
