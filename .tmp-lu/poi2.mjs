import { readFileSync } from 'node:fs';
import proj4 from 'proj4';
const toM=proj4('EPSG:4326','EPSG:32647');
const f=JSON.parse(readFileSync('/Users/beastgotfried/project/oss/packages/data/src/sites/bang-rak.json','utf8'));
const btags=new Map();
for(const e of JSON.parse(readFileSync('/Users/beastgotfried/project/oss/data/cache/lu/building.json','utf8')).elements)
  btags.set(e.type+'/'+e.id, e.tags||{});
const proj=r=>r.map(([lo,la])=>toM.forward([lo,la]));
const a2=r=>{let a=0;for(let i=0;i<r.length;i++){const [xa,ya]=r[i],[xb,yb]=r[(i+1)%r.length];a+=xa*yb-xb*ya;}return Math.abs(a/2);};
const inRing=(p,r)=>{let c=false;for(let i=0,j=r.length-1;i<r.length;j=i++){const [xi,yi]=r[i],[xj,yj]=r[j];if(((yi>p[1])!==(yj>p[1]))&&(p[0]<(xj-xi)*(p[1]-yi)/(yj-yi)+xi))c=!c;}return c;};
const blds=f.buildings.map(b=>{const rings=b.rings.map(proj);let a=a2(rings[0]);for(let i=1;i<rings.length;i++)a-=a2(rings[i]);
  let mnx=Infinity,mny=Infinity,mxx=-Infinity,mxy=-Infinity;for(const [x,y] of rings[0]){if(x<mnx)mnx=x;if(y<mny)mny=y;if(x>mxx)mxx=x;if(y>mxy)mxy=y;}
  const base=b.id.split('/').slice(0,2).join('/');
  const t=btags.get(base)||{};
  return {...b,rings,area:a,bb:[mnx,mny,mxx,mxy],w:mxx-mnx,h:mxy-mny,bTag:t.building??'(none)',levels:t['building:levels'],htag:t.height,name2:t.name};});
const med=a=>{const s=[...a].sort((x,y)=>x-y);return s.length?s[Math.floor(s.length/2)]:0;};
const byTag=new Map();
for(const b of blds) byTag.set(b.bTag,[...(byTag.get(b.bTag)||[]),b]);
console.log('buildings',blds.length,'joined to a building tag:',blds.filter(b=>b.bTag!=='(none)').length);
console.log('\n--- footprint median area (m2), width, depth, height by building=* tag (n>=6) ---');
console.log('tag'.padEnd(15),'n'.padStart(5),'medArea'.padStart(8),'p90Area'.padStart(8),'medW'.padStart(7),'medD'.padStart(7),'medH'.padStart(7));
const p90=a=>{const s=[...a].sort((x,y)=>x-y);return s[Math.floor(s.length*0.9)]};
for(const [t,v] of [...byTag.entries()].filter(([,v])=>v.length>=6).sort((x,y)=>y[1].length-x[1].length))
  console.log(t.padEnd(15),String(v.length).padStart(5),med(v.map(b=>b.area)).toFixed(0).padStart(8),p90(v.map(b=>b.area)).toFixed(0).padStart(8),med(v.map(b=>b.w)).toFixed(1).padStart(7),med(v.map(b=>b.h)).toFixed(1).padStart(7),med(v.map(b=>b.heightM)).toFixed(1).padStart(7));

// height distribution
const hs=blds.map(b=>b.heightM);
console.log('\n--- building height distribution (m) ---');
for(const t of [5,10,20,30,50,80,120,200]) console.log(`  >= ${String(t).padStart(3)} m: ${hs.filter(h=>h>=t).length}`);
console.log('  max', Math.max(...hs), 'median', med(hs));

// area distribution
const as=blds.map(b=>b.area);
console.log('\n--- footprint area distribution (m2) ---');
for(const t of [30,100,300,1000,3000,10000]) console.log(`  >= ${String(t).padStart(5)} m2: ${as.filter(a=>a>=t).length}`);
console.log('  total footprint area', (as.reduce((s,a)=>s+a,0)).toFixed(0), 'm2');

// very large footprints: what are they
console.log('\n--- 15 largest footprints ---');
for(const b of [...blds].sort((x,y)=>y.area-x.area).slice(0,15))
  console.log(`  ${b.id.padEnd(22)} ${b.bTag.padEnd(12)} ${b.area.toFixed(0).padStart(6)} m2  h=${b.heightM.toFixed(1)}m  ${b.name??''}`);
