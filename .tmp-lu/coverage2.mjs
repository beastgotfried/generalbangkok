import { readFileSync } from 'node:fs';
import proj4 from 'proj4';
const toM = proj4('EPSG:4326','EPSG:32647');
const f = JSON.parse(readFileSync('/Users/beastgotfried/project/oss/packages/data/src/sites/bang-rak.json','utf8'));
const SITE={s:13.7240,w:100.5239,n:13.7330,e:100.5331};
const [x0,y0]=toM.forward([SITE.w,SITE.s]), [x1,y1]=toM.forward([SITE.e,SITE.n]);
const BBOX_AREA=(x1-x0)*(y1-y0);
const proj=ring=>ring.map(([lo,la])=>toM.forward([lo,la]));
const area2=r=>{let a=0;for(let i=0;i<r.length;i++){const [xa,ya]=r[i],[xb,yb]=r[(i+1)%r.length];a+=xa*yb-xb*ya;}return Math.abs(a/2);};
const BLANKET='relation/20990598';
const ringArea = p => { let a=area2(p.rings[0]); for(let i=1;i<p.rings.length;i++) a-=area2(p.rings[i]); return a; };

const polys = f.landUse.map(a=>({cls:a.class,tag:a.sourceTag,id:a.id,rings:a.rings.map(proj)}));
for(const p of polys) p.area = ringArea(p);
console.log('--- raw polygon area summed, sorted (full ring, not bbox-clipped) ---');
for(const p of [...polys].sort((a,b)=>b.area-a.area).slice(0,8)) console.log(`  ${p.id.padEnd(18)} ${p.tag.padEnd(16)} ${(p.area/1e6).toFixed(3)} km2`);
console.log('  ... total polygons', polys.length);

function inRing(p,r){let c=false;for(let i=0,j=r.length-1;i<r.length;j=i++){const [xi,yi]=r[i],[xj,yj]=r[j];if(((yi>p[1])!==(yj>p[1]))&&(p[0]<(xj-xi)*(p[1]-yi)/(yj-yi)+xi))c=!c;}return c;}
const inPoly=(p,rings)=>rings.length&&inRing(p,rings[0])&&!rings.slice(1).some(h=>inRing(p,h));
const bboxOf=r=>{let a=Infinity,b=Infinity,c=-Infinity,d=-Infinity;for(const q of r)for(const [x,y] of q){if(x<a)a=x;if(y<b)b=y;if(x>c)c=x;if(y>d)d=y;}return [a,b,c,d];};
for(const p of polys) p.bb=bboxOf(p.rings);

const CELL=4, nx=Math.ceil((x1-x0)/CELL), ny=Math.ceil((y1-y0)/CELL);
console.log(`\ngrid ${nx}x${ny} @${CELL}m, bbox ${BBOX_AREA.toFixed(0)} m2`);

// two passes: with and without the blanket polygon
function pass(excludeBlanket){
  const counts=new Map(); let covered=0;
  for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
    const p=[x0+(i+0.5)*CELL, y0+(j+0.5)*CELL];
    let best=null, bestArea=Infinity;
    for(const poly of polys){
      if(excludeBlanket && poly.id===BLANKET) continue;
      const [a,b,c,d]=poly.bb; if(p[0]<a||p[0]>c||p[1]<b||p[1]>d) continue;
      if(inPoly(p,poly.rings) && poly.area<bestArea){ best=poly.cls; bestArea=poly.area; }
    }
    if(best){covered++; counts.set(best,(counts.get(best)||0)+1);} else counts.set(null,(counts.get(null)||0)+1);
  }
  return {counts, covered, total:nx*ny};
}
const A=pass(false), B=pass(true);
const fmt = (label,R)=>{ console.log(`\n--- ${label} (smallest containing polygon wins) ---`);
  for(const [k,v] of [...R.counts.entries()].sort((a,b)=>(b[1]||0)-(a[1]||0)))
    console.log(`  ${String(k).padEnd(12)} ${String(v).padStart(6)}  ${(100*v/R.total).toFixed(2).padStart(6)}%  ${(v*CELL*CELL/1e6).toFixed(4)} km2`);
};
fmt('coverage WITH blanket relation/20990598', A);
fmt('coverage WITHOUT blanket relation/20990598', B);

// per-class union area within bbox, blanket excluded, no nesting resolution (each polygon clipped by sampling alone)
console.log('\n--- class coverage inside bbox, blanket excluded, union per class (independent of nesting) ---');
const byClass=new Map();
for(const poly of polys){ if(poly.id===BLANKET) continue; byClass.set(poly.cls,[...(byClass.get(poly.cls)||[]),poly]); }
const cellCls = new Map();
for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
  const p=[x0+(i+0.5)*CELL,y0+(j+0.5)*CELL];
  for(const [cls,list] of byClass){
    let hit=false;
    for(const poly of list){ const [a,b,c,d]=poly.bb; if(p[0]<a||p[0]>c||p[1]<b||p[1]>d) continue; if(inPoly(p,poly.rings)){hit=true;break;} }
    if(hit) cellCls.set(cls,(cellCls.get(cls)||0)+1);
  }
}
for(const [k,v] of [...cellCls.entries()].sort((a,b)=>b[1]-a[1]))
  console.log(`  ${k.padEnd(12)} ${String(v).padStart(6)} cells ${(100*v/(nx*ny)).toFixed(2).padStart(6)}% ${(v*CELL*CELL/1e6).toFixed(4)} km2`);
let anyExcl=0;
for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
  const p=[x0+(i+0.5)*CELL,y0+(j+0.5)*CELL]; let hit=false;
  for(const [,list] of byClass) for(const poly of list){ const [a,b,c,d]=poly.bb; if(p[0]<a||p[0]>c||p[1]<b||p[1]>d) continue; if(inPoly(p,poly.rings)){hit=true;break;} if(hit)break; }
  if(hit) anyExcl++;
}
console.log(`  ANY non-blanket landuse polygon: ${anyExcl} cells = ${(100*anyExcl/(nx*ny)).toFixed(2)}%`);
