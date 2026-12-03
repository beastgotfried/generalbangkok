import { readFileSync } from 'node:fs';
import proj4 from 'proj4';
const toM=proj4('EPSG:4326','EPSG:32647');
const f=JSON.parse(readFileSync('/Users/beastgotfried/project/oss/packages/data/src/sites/bang-rak.json','utf8'));
const poi=JSON.parse(readFileSync('/Users/beastgotfried/project/oss/data/cache/lu/poi_center.json','utf8')).elements;
const proj=r=>r.map(([lo,la])=>toM.forward([lo,la]));
const a2=r=>{let a=0;for(let i=0;i<r.length;i++){const [xa,ya]=r[i],[xb,yb]=r[(i+1)%r.length];a+=xa*yb-xb*ya;}return Math.abs(a/2);};
const inRing=(p,r)=>{let c=false;for(let i=0,j=r.length-1;i<r.length;j=i++){const [xi,yi]=r[i],[xj,yj]=r[j];if(((yi>p[1])!==(yj>p[1]))&&(p[0]<(xj-xi)*(p[1]-yi)/(yj-yi)+xi))c=!c;}return c;};
const blds=f.buildings.map(b=>{const rings=b.rings.map(proj);let a=a2(rings[0]);for(let i=1;i<rings.length;i++)a-=a2(rings[i]);
  let mnx=Infinity,mny=Infinity,mxx=-Infinity,mxy=-Infinity;for(const [x,y] of rings[0]){if(x<mnx)mnx=x;if(y<mny)mny=y;if(x>mxx)mxx=x;if(y>mxy)mxy=y;}
  return {...b,rings,area:a,bb:[mnx,mny,mxx,mxy], w:mxx-mnx, h:mxy-mny};});
const pts=poi.filter(e=>!e.tags?.landuse).map(e=>{const c=e.center??e;return {id:e.type+"/"+e.id,t:e.tags,xy:toM.forward([c.lon,c.lat])};});
const perB=new Map();
for(const b of blds) perB.set(b.id,[]);
let orphans=0;
for(const p of pts){ let hit=null;
  for(const b of blds){ const [a,c,d,e]=b.bb; if(p.xy[0]<a||p.xy[0]>d||p.xy[1]<c||p.xy[1]>e) continue; if(inRing(p.xy,b.rings[0])){hit=b.id;break;} }
  if(hit) perB.get(hit).push(p); else orphans++; }
console.log('POIs total',pts.length,'inside a footprint',pts.length-orphans,'outside',orphans);
const withPoi=[...perB.entries()].filter(([,v])=>v.length>0);
console.log('buildings',blds.length,'with >=1 POI',withPoi.length, `(${(100*withPoi.length/blds.length).toFixed(1)}%)`);

// building raw tag classes vs area/height
const byTag=new Map();
for(const b of blds){ const k=b.provenance?.note?.match(/building=([a-z_]+)/)?.[1] ?? 'untagged';
  const t=(k); byTag.set(t,[...(byTag.get(t)||[]),b]); }
const med=a=>{const s=[...a].sort((x,y)=>x-y);return s.length?s[Math.floor(s.length/2)]:0;};
console.log('\n--- footprint median area (m2) and median height (m) by building tag ---');
console.log('tag'.padEnd(16),'n'.padStart(5),'medArea'.padStart(9),'medH'.padStart(7),'medW'.padStart(7),'medD'.padStart(7));
const rows=[...byTag.entries()].filter(([,v])=>v.length>=6).sort((a,b)=>b[1].length-a[1].length);
for(const [t,v] of rows) console.log(t.padEnd(16),String(v.length).padStart(5),med(v.map(b=>b.area)).toFixed(0).padStart(9),med(v.map(b=>b.heightM)).toFixed(1).padStart(7),med(v.map(b=>b.w)).toFixed(1).padStart(7),med(v.map(b=>b.h)).toFixed(1).padStart(7));

// POI-derived use per building
const officeT=/(office|company|bank|insurance|government)/;
const shopT=/shop|mall|retail/;
const foodT=/restaurant|cafe|bar|fast_food|pub/;
const stayT=/hotel|hostel|apartment|guest_house/;
let nOffice=0,nShop=0,nStay=0,nFoodOnly=0,nNone=0;
for(const [id,list] of perB){
  const keys=list.map(p=>Object.keys(p.t).join(','));
  const hasOffice=list.some(p=>p.t.office);
  const hasShop=list.some(p=>p.t.shop);
  const hasStay=list.some(p=>p.t.tourism && /hotel|hostel|apartment|guest_house/.test(p.t.tourism));
  if(hasOffice)nOffice++; else if(hasShop)nShop++; else if(hasStay)nStay++; else if(list.length)nFoodOnly++; else nNone++;
}
console.log(`\nbuildings with an office=* POI inside: ${nOffice}`);
console.log(`buildings with a shop=* POI but no office: ${nShop}`);
console.log(`buildings with accommodation tourism=* POI but no office/shop: ${nStay}`);
console.log(`buildings with only food/other POIs: ${nFoodOnly}`);
console.log(`buildings with no POI at all: ${nNone}`);
console.log(`\nbuildings with ANY use-bearing POI (office|shop|tourism): ${[...perB.values()].filter(l=>l.some(p=>p.t.office||p.t.shop||p.t.tourism)).length}`);
