import { referenceRules, siteContext } from '@sitelens/data';
import type { Scenario } from '@sitelens/domain';
import { evaluateScenario } from './packages/engine/src/evaluate';
import { makeRoadFrame } from './packages/engine/src/road';
import { project } from './packages/engine/src/projection';
import { normalizePolygon } from './packages/engine/src/geometry';

const preset = siteContext.presets[0]!;
function sc(over: Partial<Scenario['program']> = {}, roadW?: number): Scenario {
  return {
    schemaVersion: 1, id: preset.id, siteId: siteContext.id, origin: siteContext.origin,
    plot: preset.ring, plotEvidence: 'assumed', zoneEvidence: 'unknown',
    road: roadW ? { ...preset.road, widthM: roadW } : preset.road,
    program: { use: 'condominium', floorHeightM: 3.2, targetFloors: 7, coverageRatio: 0.6, ...over },
    rules: referenceRules,
  };
}
const norm = normalizePolygon({ outer: preset.ring.map(p => project(p, siteContext.origin)), holes: [] });
const rf = makeRoadFrame(preset.road.a, preset.road.b, preset.road.widthM, norm, siteContext.origin);
if (rf.ok) {
  const opp = { x: rf.frame.a.x - rf.frame.interiorNormal.x*(rf.frame.widthM/2), y: rf.frame.a.y - rf.frame.interiorNormal.y*(rf.frame.widthM/2) };
  console.log('opposite boundary point:', opp);
  const d = norm.outer.map(p => (p.x-opp.x)*rf.frame.interiorNormal.x + (p.y-opp.y)*rf.frame.interiorNormal.y);
  console.log('plot vertex distance from opposite boundary:', d);
  console.log('min distance:', Math.min(...d), '=> max allowed height', 2*Math.min(...d));
  console.log('per-vertex allowed top elevation:', d.map(x=>2*x));
}

for (const tf of [7, 8, 9, 12, 20, 30]) {
  const a = evaluateScenario(sc(tf));
  console.log(`\n### targetFloors=${tf} verdict=${a.verdict} maxGfa=${a.maxGfaM2.toFixed(3)} envPlates=${a.envelope.length}`);
  console.log('  envelope areas:', a.envelope.map(p=>p.areaM2.toFixed(3)).join(' '));
  for (const s of a.schemes) {
    console.log(`  [${s.name}] floors=${s.metrics.floors} fp=${s.metrics.footprintAreaM2.toFixed(3)} gfa=${s.metrics.grossFloorAreaM2.toFixed(3)} far=${s.metrics.far.toFixed(6)} osr%=${s.metrics.osrPercent.toFixed(4)} open=${s.metrics.openSpaceM2.toFixed(3)} h=${s.metrics.heightM.toFixed(2)} verdict=${s.verdict}`);
    console.log('    plates:', s.floors.map(f=>f.areaM2.toFixed(2)).join(' '));
    const fails = s.findings.filter(f=>f.status!=='pass' && f.relation!=='informational');
    if (fails.length) console.log('    non-pass:', fails.map(f=>`${f.id}:${f.status}`).join(' '));
  }
}
