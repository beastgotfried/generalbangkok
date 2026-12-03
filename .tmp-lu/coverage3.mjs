import { readFileSync } from 'node:fs';
import proj4 from 'proj4';
const toM=proj4('EPSG:4326','EPSG:32647');
const f=JSON.parse(readFileSync('/Users/beastgotfried/project/oss/packages/data/src/sites/bang-rak.json','utf8'));
const SITE={s:13.7240,w:100.5239,n:13.7330,e:100.5331};
const [x0,y0]=toM.forward([SITE.w,SITE.s]),[x1,y1]=toM.forward([SITE.e,SITE.n]);
const proj=r=>r.map(([lo,la])=>toM.forward([lo,la]));
const BLANKET='relation/20990598';
const a2=r=>{let a=0;for(let i=0;i<r.length;i++){const [xa,ya]=r[i],[xb,yb]=r[(i+1)%r.length];a+=xa*yb-xb*ya;}return Math.abs(a/2);};
const polys=f.landUse.map(u=>({id:u.id,cls:u.class,rings:u.rings.map(proj)}));
for(const p of polys) p.area=a2(p.rings[0])-p.rings.slice(1).reduce((s,h)=>s+a2(h),0);
const bld=f.buildings.map(b=>({rings:b.rings.map(proj)}));
const bb=r=>{let a=Infinity,b=Infinity,c=-Infinity,d=-Infinity;for(const q of r)for(const [x,y] of q){if(x<a)a=x;if(y<b)b=y;if(x>c)c=x;if(y>d)d=y;}return[a,b,c,d];};
for(const p of polys)p.bb=bb(p.rings);
for(const p of bld)p.bb=bb(p.rings);
const inRing=(p,r)=>{let c=false;for(let i=0,j=r.length-1;i<r.length;j=i++){const [xi,yi]=r[i],[xj,yj]=r[j];if(((yi>p[1])!==(yj>p[1]))&&(p[0]<(xj-xi)*(p[1]-yi)/(yj-yi)+xi))c=!c;}return c;};
const inPoly=(p,rings)=>rings.length&&inRing(p,rings[0])&&!rings.slice(1).some(h=>inRing(p,h));
// roads for corridor test
const roads=f.roads.map(r=>({line:r.line.map(([lo,la])=>toM.forward([lo,la])),w:r.widthM}));
function distToRoads(p){ let best=Infinity; for(const r of roads){ for(let i=0;i<r.line.length-1;i++){ const [ax,ay]=r.line[i],[bx,by]=r.line[i+1]; const dx=bx-ax,dy=by-ay; const L=dx*dx+dy*dy; let t=L>0?((p[0]-ax)*dx+(p[1]-ay)*dy)/L:0; t=Math.max(0,Math.min(1,t)); const ex=ax+t*dx-p[0],ey=ay+t*dy-p[1]; const d=Math.hypot(ex,ey); if(d<best)best=d; } } return best; }
const CELL=4,nx=Math.ceil((x1-x0)/CELL),ny=Math.ceil((y1-y0)/CELL),T=nx*ny,A=CELL*CELL;
let luNoBlanket=0, luAny=0, isBld=0, both1=0, none_blanket=0, none_any=0;
const empty=[];
for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
  const p=[x0+(i+0.5)*CELL,y0+(j+0.5)*CELL];
  let anyLU=false, npLU=false;
  for(const poly of polys){const [a,b,c,d]=poly.bb;if(p[0]<a||p[0]>c||p[1]<b||p[1]>d)continue;if(inPoly(p,poly.rings)){anyLU=true;if(poly.id!==BLANKET)npLU=true;}}
  let bd=false; for(const b of bld){const [a,c,d,e]=b.bb;if(p[0]<a||p[0]>c||p[1]<c||p[1]>e)continue;if(inPoly(p,b.rings)){bd=true;break;}}
  if(anyLU)luAny++; if(npLU)luNoBlanket++; if(bd)isBld++;
  if(npLU&&bd)both1++;
  if(!anyLU&&!bd){none_any++;empty.push(p);}
  if(!npLU&&!bd){none_blanket++; if(!anyLU){} }
}
const pct=n=>(100*n/T).toFixed(2);
console.log(`bbox ${(T*A).toFixed(0)} m2, grid ${nx}x${ny} @${CELL} m`);
console.log(`landuse polygon, any (incl blanket):        ${luAny}  ${pct(luAny)}%  ${(luAny*A/1e6).toFixed(4)} km2`);
console.log(`landuse polygon, blanket excluded:          ${luNoBlanket}  ${pct(luNoBlanket)}%  ${(luNoBlanket*A/1e6).toFixed(4)} km2`);
console.log(`building footprint:                          ${isBld}  ${pct(isBld)}%  ${(isBld*A/1e6).toFixed(4)} km2`);
console.log(`non-blanket landuse AND building:            ${both1}  ${pct(both1)}%`);
console.log(`UNION(any landuse, building):                ${T-none_any}  ${pct(T-none_any)}%`);
console.log(`EMPTY = no landuse polygon of any kind, no building: ${none_any}  ${pct(none_any)}%  ${(none_any*A).toFixed(0)} m2`);
console.log(`EMPTY relative to blanket-excluded landuse:  ${none_blanket}  ${pct(none_blanket)}%  ${(none_blanket*A).toFixed(0)} m2`);
// how much of the empty set is road corridor
let within5=0,within10=0,within20=0;
for(const p of empty){const d=distToRoads(p); if(d<=5)within5++; if(d<=10)within10++; if(d<=20)within20++;}
const tot=none_any||1;
console.log(`\nof the ${none_any} empty cells: within 5 m of a road centreline: ${within5} (${(100*within5/tot).toFixed(1)}%); within 10 m: ${within10} (${(100*within10/tot).toFixed(1)}%); within 20 m: ${within20} (${(100*within20/tot).toFixed(1)}%)`);
