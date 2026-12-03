import { referenceRules, siteContext } from '@sitelens/data';
import type { Scenario } from '@sitelens/domain';
import { evaluateScenario } from './packages/engine/src/evaluate';
const preset = siteContext.presets[0]!;
function sc(tf: number, roadW = 10.5): Scenario {
  return { schemaVersion: 1, id: preset.id, siteId: siteContext.id, origin: siteContext.origin,
    plot: preset.ring, plotEvidence: 'assumed', zoneEvidence: 'unknown',
    road: { ...preset.road, widthM: roadW },
    program: { use: 'condominium', floorHeightM: 3.2, targetFloors: tf, coverageRatio: 0.6 },
    rules: referenceRules };
}
for (const tf of [20, 30]) {
  const a = evaluateScenario(sc(tf));
  console.log(`\n##### tf=${tf} maxGfa=${a.maxGfaM2.toFixed(3)}`);
  console.log('envelope levels/areas:', a.envelope.map(p=>`L${p.level}:${p.areaM2.toFixed(2)}`).join(' '));
  for (const s of a.schemes) {
    console.log(`[${s.name}] floors=${s.metrics.floors} fp=${s.metrics.footprintAreaM2.toFixed(2)} gfa=${s.metrics.grossFloorAreaM2.toFixed(3)} far=${s.metrics.far.toFixed(4)} osr=${s.metrics.osrPercent.toFixed(3)} openSpace=${s.metrics.openSpaceM2.toFixed(3)} h=${s.metrics.heightM}`);
    console.log('  areas:', s.floors.map(f=>f.areaM2.toFixed(2)).join(' '));
    console.log('  sum of plates:', s.floors.reduce((x,f)=>x+f.areaM2,0).toFixed(4));
  }
}
// high-rise engaging: tf=8 detail
const b = evaluateScenario(sc(8));
console.log('\n##### tf=8 (high-rise engaged)');
console.log('envelope:', b.envelope.map(p=>`L${p.level}:${p.areaM2.toFixed(2)}`).join(' '), 'sum', b.envelope.reduce((x,p)=>x+p.areaM2,0).toFixed(3));
for (const s of b.schemes) {
  console.log(`[${s.name}] floors=${s.metrics.floors} fp=${s.metrics.footprintAreaM2.toFixed(2)} gfa=${s.metrics.grossFloorAreaM2.toFixed(3)} h=${s.metrics.heightM}`);
  console.log('  areas:', s.floors.map(f=>f.areaM2.toFixed(2)).join(' '));
  console.log('  all findings:', s.findings.map(f=>`${f.id}=${f.status}`).join(' '));
}
// narrow road: high-rise forbidden
const c = evaluateScenario(sc(10, 9));
console.log('\n##### tf=10 road 9 m (below 10 m minimum)');
console.log(c.schemes.map(s=>`${s.name} f=${s.metrics.floors} h=${s.metrics.heightM} gfa=${s.metrics.grossFloorAreaM2.toFixed(2)}`).join(' ; '));
console.log('gate findings:', c.findings.filter(f=>/high-rise/.test(f.id)).map(f=>`${f.id}=${f.status}(${f.measured}/${f.limit})`).join(' '));
console.log(c.warnings.filter(w=>/high-rise|High-rise/i.test(w)).join('\n'));
