import { readFileSync } from 'node:fs';
import proj4 from 'proj4';
const toM = proj4('EPSG:4326', 'EPSG:32647');
const SITE = { s: 13.7240, w: 100.5239, n: 13.7330, e: 100.5331 };
const [x0,y0] = toM.forward([SITE.w, SITE.s]);
const [x1,y1] = toM.forward([SITE.e, SITE.n]);
const BBOX_AREA = Math.abs((x1-x0)*(y1-y0));
console.log('bbox projected extents m:', (x1-x0).toFixed(1), 'x', (y1-y0).toFixed(1));
console.log('bbox area m2:', BBOX_AREA.toFixed(0), '=', (BBOX_AREA/1e6).toFixed(4), 'km2');

function ringArea(ring) {
  // ring: [[lon,lat],...] closed or open; compute planar area in metres
  const pts = ring.map(([lo,la]) => toM.forward([lo,la]));
  let a = 0;
  for (let i=0;i<pts.length;i++){ const [xa,ya]=pts[i]; const [xb,yb]=pts[(i+1)%pts.length]; a += xa*yb - xb*ya; }
  return Math.abs(a/2);
}
// clip polygon to bbox (Sutherland-Hodgman)
function clip(pts, bbox) {
  const { w,s,e,n } = bbox;
  const inside = [
    p => p[0] >= w, p => p[0] <= e, p => p[1] >= s, p => p[1] <= n,
  ];
  const inter = [
    (p,q) => { const t=(w-p[0])/(q[0]-p[0]); return [w, p[1]+t*(q[1]-p[1])]; },
    (p,q) => { const t=(e-p[0])/(q[0]-p[0]); return [e, p[1]+t*(q[1]-p[1])]; },
    (p,q) => { const t=(s-p[1])/(q[1]-p[1]); return [p[0]+t*(q[0]-p[0]), s]; },
    (p,q) => { const t=(n-p[1])/(q[1]-p[1]); return [p[0]+t*(q[0]-p[0]), n]; },
  ];
  let out = pts;
  for (let k=0;k<4;k++) {
    const inp = out; out = [];
    if (inp.length === 0) break;
    for (let i=0;i<inp.length;i++) {
      const cur = inp[i], prev = inp[(i+inp.length-1)%inp.length];
      const ci = inside[k](cur), pi = inside[k](prev);
      if (ci) { if (!pi) out.push(inter[k](prev,cur)); out.push(cur); }
      else if (pi) out.push(inter[k](prev,cur));
    }
  }
  return out;
}

const lu = JSON.parse(readFileSync('/Users/beastgotfried/project/oss/data/cache/lu/landuse_geom.json','utf8'));
const rows = [];
for (const el of lu.elements) {
  const key = el.tags?.landuse ?? '(none)';
  if (el.type === 'way' && el.geometry) {
    const coords = el.geometry.map(g => [g.lon, g.lat]);
    if (coords.length < 4) { rows.push({key, id:`way/${el.id}`, area:0, note:'degenerate'}); continue; }
    const cl = clip(coords, SITE);
    rows.push({ key, id:`way/${el.id}`, area: cl.length>=3 ? ringArea(cl) : 0, raw: ringArea(coords), name: el.tags?.name });
  } else if (el.type === 'relation' && el.members) {
    let outer = [];
    for (const m of el.members) if (m.role==='outer' && m.geometry) outer = m.geometry.map(g=>[g.lon,g.lat]);
    if (outer.length >= 4) {
      const cl = clip(outer, SITE);
      rows.push({ key, id:`relation/${el.id}`, area: cl.length>=3?ringArea(cl):0, raw: ringArea(outer), name: el.tags?.name });
    } else rows.push({ key, id:`relation/${el.id}`, area:0, note:'no outer geom' });
  }
}
rows.sort((a,b)=>b.area-a.area);
const byKey = new Map();
for (const r of rows) { const k=r.key; byKey.set(k,(byKey.get(k)||0)+r.area); }
const clippedTotal = rows.reduce((s,r)=>s+r.area,0);
console.log('\n--- per-value total clipped area (raw sum, overlaps double-counted) ---');
for (const [k,v] of [...byKey.entries()].sort((a,b)=>b[1]-a[1]))
  console.log(`  ${k.padEnd(20)} ${(v).toFixed(0).padStart(8)} m2  ${(100*v/BBOX_AREA).toFixed(2).padStart(6)}% of bbox`);
console.log('\nsum of all landuse polygons:', clippedTotal.toFixed(0), 'm2 =', (100*clippedTotal/BBOX_AREA).toFixed(1), '% of bbox (overlap counted twice)');

console.log('\n--- 15 largest landuse polygons ---');
for (const r of rows.slice(0,15)) console.log(`  ${r.id.padEnd(16)} ${r.key.padEnd(14)} ${r.area.toFixed(0).padStart(8)} m2  ${r.name??''}`);

console.log('\n--- area size distribution ---');
const buckets=[[0,100],[100,500],[500,1000],[1000,5000],[5000,10000],[10000,50000],[50000,1e9]];
for(const [lo,hi] of buckets){ const n=rows.filter(r=>r.area>=lo&&r.area<hi).length; const a=rows.filter(r=>r.area>=lo&&r.area<hi).reduce((s,r)=>s+r.area,0); console.log(`  ${lo}-${hi}: n=${n} area=${a.toFixed(0)} m2`); }
console.log('\nmedian polygon area:', rows[Math.floor(rows.length/2)].area.toFixed(0), 'm2');
console.log('total polygons:', rows.length);
