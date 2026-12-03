import { readFileSync } from 'node:fs';
import proj4 from 'proj4';
const toM=proj4('EPSG:4326','EPSG:32647');
const f=JSON.parse(readFileSync('/Users/beastgotfried/project/oss/packages/data/src/sites/bang-rak.json','utf8'));
const btags=new Map();
for(const e of JSON.parse(readFileSync('/Users/beastgotfried/project/oss/data/cache/lu/building.json','utf8')).elements) btags.set(e.type+'/'+e.id,e.tags||{});
const proj=r=>r.map(([lo,la])=>toM.forward([lo,la]));
const a2=r=>{let a=0;for(let i=0;i<r.length;i++){const [xa,ya]=r[i],[xb,yb]=r[(i+1)%r.length];a+=xa*yb-xb*ya;}return Math.abs(a/2);};
const med=a=>{const s=[...a].sort((x,y)=>x-y);return s.length?s[Math.floor(s.length/2)]:0;};
const blds=f.buildings.map(b=>{const rings=b.rings.map(proj);let a=a2(rings[0]);
 const xs=rings[0].map(p=>p[0]), ys=rings[0].map(p=>p[1]);
 const t=btags.get(b.id.split('/').slice(0,2).join('/'))||{};
 return {...b,area:a,w:Math.max(...xs)-Math.min(...xs),d:Math.max(...ys)-Math.min(...ys),bTag:t.building??'(none)',name2:t.name};});
const small=blds.filter(b=>b.area<100);
console.log('buildings < 100 m2:',small.length,'median width',med(small.map(b=>b.w)).toFixed(1),'m median depth',med(small.map(b=>b.d)).toFixed(1),'m');
console.log('buildings < 100 m2 with width < 10 m:',small.filter(b=>b.w<10).length);
console.log('buildings with an OSM name:',blds.filter(b=>b.name).length,'of',blds.length);
const yes=blds.filter(b=>/^(yes|roof|tower)$/.test(b.bTag));
console.log('building=yes/roof/tower with an OSM name:',yes.filter(b=>b.name).length,'of',yes.length);
console.log('\nname keywords on generic footprints (a heuristic, NOT data):');
const kw={hotel:/hotel|hostel|inn|resort/i,condo:/condo|residence|resident|apart|suite| mansion|tower/i,office:/office|tower|centre|center|building|plaza/i,temple:/wat|temple|shrine|ศาล|วัด/i,shop:/market|mall|plaza|7-eleven/i};
for(const [k,re] of Object.entries(kw)) console.log(`  ${k.padEnd(9)} ${yes.filter(b=>b.name&&re.test(b.name)).length}`);
console.log('\n--- aspect ratio (w/d) for tagged groups ---');
for(const t of ['house','terrace','apartments','office','commercial','warehouse']){
  const s=blds.filter(b=>b.bTag===t); if(s.length<5) continue;
  console.log(`  ${t.padEnd(12)} n=${String(s.length).padStart(4)} median w/d=${med(s.map(b=>b.w/Math.max(b.d,0.1))).toFixed(2)}`);
}
