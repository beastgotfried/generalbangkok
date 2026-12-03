import { readFileSync } from 'node:fs';
import proj4 from 'proj4';
const toM=proj4('EPSG:4326','EPSG:32647');
const f=JSON.parse(readFileSync('/Users/beastgotfried/project/oss/packages/data/src/sites/bang-rak.json','utf8'));
const btags=new Map();
for(const e of JSON.parse(readFileSync('/Users/beastgotfried/project/oss/data/cache/lu/building.json','utf8')).elements) btags.set(e.type+'/'+e.id,e.tags||{});
const proj=r=>r.map(([lo,la])=>toM.forward([lo,la]));
const a2=r=>{let a=0;for(let i=0;i<r.length;i++){const [xa,ya]=r[i],[xb,yb]=r[(i+1)%r.length];a+=xa*yb-xb*ya;}return Math.abs(a/2);};
const blds=f.buildings.map(b=>{const rings=b.rings.map(proj);let a=a2(rings[0]);for(let i=1;i<rings.length;i++)a-=a2(rings[i]);
  const t=btags.get(b.id.split('/').slice(0,2).join('/'))||{};
  const cx=rings[0].reduce((s,p)=>s+p[0],0)/rings[0].length, cy=rings[0].reduce((s,p)=>s+p[1],0)/rings[0].length;
  return {...b,area:a,cx,cy,bTag:t.building??'(none)'};});
const USE=c=>/^office|^commercial|^retail|^hotel|^apartments|^house|^terrace|^residential|^school|^hospital|^temple|^warehouse|^industrial|^train_station|^tower/.test(c)?c:null;
const GROUPS={'office|commercial|retail|hotel':/^(office|commercial|retail|hotel)$/,'apartments|residential|house|terrace':/^(apartments|residential|house|terrace)$/,'civic (school|hospital|temple)':/^(school|hospital|temple)$/,'industrial|warehouse':/^(industrial|warehouse)$/,'yes|roof|other':/^(yes|roof|tower|garages|ruins|\(none\))$/};
function table(label,set){ console.log(`\n--- ${label} (n=${set.length}) ---`);
  const m=new Map(); for(const b of set){ let g='unmatched'; for(const [k,re] of Object.entries(GROUPS)) if(re.test(b.bTag)) g=k; m.set(g,(m.get(g)||0)+1); }
  for(const [k,v] of [...m.entries()].sort((a,b)=>b[1]-a[1])) console.log(`  ${k.padEnd(38)} ${String(v).padStart(5)}  ${(100*v/set.length).toFixed(1)}%`);
}
table('ALL buildings', blds);
table('footprint area >= 3000 m2', blds.filter(b=>b.area>=3000));
table('footprint area 1000-3000 m2', blds.filter(b=>b.area>=1000&&b.area<3000));
table('footprint area < 100 m2', blds.filter(b=>b.area<100));
table('height >= 50 m', blds.filter(b=>b.heightM>=50));
table('height >= 20 m', blds.filter(b=>b.heightM>=20));
table('height < 10 m', blds.filter(b=>b.heightM<10));

// road distance / hierarchy
const roads=f.roads.map(r=>({line:r.line.map(([lo,la])=>toM.forward([lo,la])),hw:r.highway||'(none)',w:r.widthM,e:r.widthEvidence}));
function nearestRoad(p){ let best={d:Infinity,hw:null}; for(const r of roads){ for(let i=0;i<r.line.length-1;i++){ const [ax,ay]=r.line[i],[bx,by]=r.line[i+1]; const dx=bx-ax,dy=by-ay; const L=dx*dx+dy*dy; let t=L>0?((p[0]-ax)*dx+(p[1]-ay)*dy)/L:0; t=Math.max(0,Math.min(1,t)); const d=Math.hypot(ax+t*dx-p[0],ay+t*dy-p[1]); if(d<best.d)best={d,hw:r.hw,w:r.w}; } } return best; }
for(const b of blds) b.near=nearestRoad([b.cx,b.cy]);
const hw=new Map(); for(const r of roads) hw.set(r.hw,(hw.get(r.hw)||0)+1);
console.log('\n--- road classes in fixture ---');
console.log([...hw.entries()].sort((a,b)=>b[1]-a[1]).map(([k,v])=>`${k}:${v}`).join('  '));
table('facing primary/secondary/trunk (nearest road <= 30 m)', blds.filter(b=>b.near.d<=30&&/^(primary|secondary|trunk)$/.test(b.near.hw||'')));
table('nearest road is service (<= 30 m)', blds.filter(b=>b.near.d<=30&&b.near.hw==='service'));
table('nearest road > 60 m away', blds.filter(b=>b.near.d>60));
const near= blds.filter(b=>b.near.d<=30&&/^(primary|secondary|trunk)$/.test(b.near.hw||''));
console.log(`\nbuildings with a primary/secondary/trunk road within 30 m: ${near.length} of ${blds.length} (${(100*near.length/blds.length).toFixed(1)}%)`);
console.log(`height evidence: verified ${blds.filter(b=>b.heightEvidence==='verified').length}, assumed ${blds.filter(b=>b.heightEvidence==='assumed').length}`);
console.log(`width evidence on roads: verified ${roads.filter(r=>r.e==='verified').length}, assumed ${roads.filter(r=>r.e!=='verified').length}`);
