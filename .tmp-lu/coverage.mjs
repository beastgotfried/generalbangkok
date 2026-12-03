import { readFileSync } from 'node:fs';
import proj4 from 'proj4';
const toM = proj4('EPSG:4326','EPSG:32647');
const f = JSON.parse(readFileSync('/Users/beastgotfried/project/oss/packages/data/src/sites/bang-rak.json','utf8'));
const SITE = { s:13.7240, w:100.5239, n:13.7330, e:100.5331 };
const [x0,y0] = toM.forward([SITE.w,SITE.s]);
const [x1,y1] = toM.forward([SITE.e,SITE.n]);
const BBOX_AREA = (x1-x0)*(y1-y0);

const proj = ring => ring.map(([lo,la]) => toM.forward([lo,la]));
function inRing(p, ring){ let c=false; for(let i=0,j=ring.length-1;i<ring.length;j=i++){ const [xi,yi]=ring[i],[xj,yj]=ring[j]; if(((yi>p[1])!==(yj>p[1])) && (p[0] < (xj-xi)*(p[1]-yi)/(yj-yi)+xi)) c=!c; } return c; }
function inPoly(p, rings){ if(!rings.length) return false; if(!inRing(p,rings[0])) return false; for(let i=1;i<rings.length;i++) if(inRing(p,rings[i])) return false; return true; }

// union areas: landuse polygons (rings[0]=outer, rest holes) and buildings
const luPolys = f.landUse.map(a => ({ cls:a.class, tag:a.sourceTag, id:a.id, rings:a.rings.map(proj) }));
const bPolys  = f.buildings.map(b => ({ id:b.id, rings:b.rings.map(proj) }));

// bbox-index each polygon
const bboxOf = rings => { let a=Infinity,b=Infinity,c=-Infinity,d=-Infinity; for(const r of rings) for(const [x,y] of r){ if(x<a)a=x; if(y<b)b=y; if(x>c)c=x; if(y>d)d=y; } return [a,b,c,d]; };
for(const p of luPolys) p.bb = bboxOf(p.rings);
for(const p of bPolys)  p.bb = bboxOf(p.rings);

const CELL = 4;
const nx = Math.ceil((x1-x0)/CELL), ny = Math.ceil((y1-y0)/CELL);
console.log('grid', nx, 'x', ny, '=', nx*ny, 'cells of', CELL, 'm; bbox area', BBOX_AREA.toFixed(0), 'm2');

const cls = new Array(nx*ny).fill(null);
const bld = new Uint8Array(nx*ny);
const idx = (i,j) => j*nx+i;

for (let j=0;j<ny;j++) for (let i=0;i<nx;i++) {
  const p = [x0 + (i+0.5)*CELL, y0 + (j+0.5)*CELL];
  for (const poly of luPolys) {
    const [a,b,c,d] = poly.bb;
    if (p[0]<a||p[0]>c||p[1]<b||p[1]>d) continue;
    if (inPoly(p, poly.rings)) { cls[idx(i,j)] = poly.cls; break; }
  }
  for (const poly of bPolys) {
    const [a,b,c,d] = poly.bb;
    if (p[0]<a||p[0]>c||p[1]<b||p[1]>d) continue;
    if (inPoly(p, poly.rings)) { bld[idx(i,j)] = 1; break; }
  }
}
const CELL_AREA = CELL*CELL;
const total = nx*ny;
const count = o => { const m=new Map(); for(const v of cls) m.set(v,(m.get(v)||0)+1); return m; };
const m = count();
console.log('\n--- grid cell counts (union, no double counting) ---');
for (const [k,v] of [...m.entries()].sort((a,b)=>(b[1]||0)-(a[1]||0)))
  console.log(`  ${String(k).padEnd(12)} ${String(v).padStart(6)} cells  ${(100*v/total).toFixed(2).padStart(6)}%  ${(v*CELL_AREA/1e6).toFixed(4)} km2`);
const mappedCells = [...m.entries()].filter(([k])=>k!==null).reduce((s,[,v])=>s+v,0);
console.log(`  MAPPED landuse  ${mappedCells} cells = ${(100*mappedCells/total).toFixed(2)}%`);
console.log(`  building-only ${bld.reduce((s,v)=>s+v,0)} cells`);
let bOnly=0, both=0, luOnly=0, neither=0;
for (let i=0;i<nx*ny;i++){ const l=cls[i]!==null, b=bld[i]===1; if(l&&b)both++; else if(l)luOnly++; else if(b)bOnly++; else neither++; }
console.log(`  in landuse AND building: ${both}`);
console.log(`  landuse only: ${luOnly}`);
console.log(`  building only (no landuse): ${bOnly}`);
console.log(`  neither: ${neither} = ${(100*neither/total).toFixed(2)}%`);
console.log(`  union (landuse | building): ${total-neither} = ${(100*(total-neither)/total).toFixed(2)}%`);

// connected components of "neither"
const seen = new Uint8Array(nx*ny);
const comps = [];
for (let j=0;j<ny;j++) for (let i=0;i<nx;i++) {
  const s = idx(i,j); if (seen[s] || cls[s]!==null || bld[s]===1) continue;
  let stack=[[i,j]], n=0, minx=Infinity,maxx=-Infinity,miny=Infinity,maxy=-Infinity;
  seen[s]=1;
  while(stack.length){ const [ci,cj]=stack.pop(); n++; minx=Math.min(minx,ci);maxx=Math.max(maxx,ci);miny=Math.min(miny,cj);maxy=Math.max(maxy,cj);
    for(const [di,dj] of [[1,0],[-1,0],[0,1],[0,-1]]){ const ni=ci+di, nj=cj+dj; if(ni<0||nj<0||ni>=nx||nj>=ny) continue; const k=idx(ni,nj); if(seen[k]||cls[k]!==null||bld[k]===1) continue; seen[k]=1; stack.push([ni,nj]); } }
  comps.push({ n, area:n*CELL_AREA, w:(maxx-minx+1)*CELL, h:(maxy-miny+1)*CELL });
}
comps.sort((a,b)=>b.area-a.area);
console.log(`\nunmapped connected regions: ${comps.length}`);
console.log('--- 12 largest unmapped regions (a contiguous run of cells with no landuse polygon and no building) ---');
comps.slice(0,12).forEach((c,k)=>console.log(`  #${k+1} ${c.area.toFixed(0).padStart(7)} m2  bbox ${c.w.toFixed(0)}x${c.h.toFixed(0)} m`));
const sizes=[0,500,2000,5000,20000,1e9]; let acc=0;
console.log('\n--- unmapped region size distribution ---');
for(let k=0;k<sizes.length-1;k++){ const sel=comps.filter(c=>c.area>=sizes[k]&&c.area<sizes[k+1]); console.log(`  ${sizes[k]}-${sizes[k+1]}: ${sel.length} regions, ${sel.reduce((s,c)=>s+c.area,0).toFixed(0)} m2`); }
