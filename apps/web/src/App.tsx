import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowClockwiseIcon, ArrowDownIcon, ArrowSquareOutIcon, ArrowUUpLeftIcon, ArrowUUpRightIcon,
  BuildingsIcon, CheckCircleIcon, CubeIcon, DownloadSimpleIcon, EyeIcon, FileTextIcon,
  InfoIcon, MapPinIcon, MinusIcon, PathIcon, PencilSimpleIcon, PlusIcon, RulerIcon, StackIcon,
  PersonSimpleWalkIcon, WarningCircleIcon, XCircleIcon,
} from '@phosphor-icons/react';
import { siteContext as silomContext, referenceRules } from '@sitelens/data';
import { breakdownUsableArea, project, ringCentroid } from '@sitelens/engine';
import type { Assessment, Finding, LandUseClass, LonLat, Program, Scenario, Scheme, SiteContext, SourceReference } from '@sitelens/domain';
import { PLAN_MAX_ZOOM, PLAN_MIN_ZOOM, PlanView } from './PlanView';
import { useAnalysis } from './use-analysis';
import { initialScenario, restoreStudy, saveStudy, storedSavedAt, studyStorageKeys } from './storage';
import { number, plural, PROVENANCE_LABEL, comparisonQuantity, quantity } from './format';
import { allocateRounded } from './ledger';
import { LAND_USE_COLOR, LAND_USE_LABEL } from './land-use-style';
import { ScenePanel } from './ScenePanel';
import type { OrbitPose } from './SceneView';
import { MiniMap } from './MiniMap';
import { NeighbourhoodPanel } from './Neighbourhood';
import { AreaCharacter } from './AreaCharacter';
import { chooseFacingRoad } from './road-choice';
import { nearestFrontageRoads } from './place-plot';
import type { WalkerPose } from './street-graph';
import { UsableArea } from './UsableArea';
import { ConstraintPanel } from './ConstraintPanel';

function Slider({ label, value, min, max, step = 1, suffix, onChange, hint }: {
  label: string; value: number; min: number; max: number; step?: number;
  suffix: string; onChange: (value: number) => void; hint?: string;
}) {
  return <label className="slider-field"><span className="field-label"><span>{label}</span><output>{number(value, 1)}<small>{suffix}</small></output></span>
    <input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={event => onChange(Number(event.target.value))} />
    {hint && <span className="field-hint">{hint}</span>}
  </label>;
}

function Section({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return <section className="control-section"><h2>{icon}{title}</h2>{children}</section>;
}

function SourceLink({ source }: { source: SourceReference }) {
  return <li className="source-record">
    {source.url
      ? <a href={source.url} target="_blank" rel="noreferrer">{source.title}<ArrowSquareOutIcon /></a>
      : <strong>{source.title}</strong>}
    <span className="source-meta">{source.publisher}{source.license ? ` · ${source.license}` : ''}</span>
  </li>;
}

/** Split multi-sentence explanations into crisp scannable bullet pointers. */
function splitPointers(text: string): string[] {
  return text
    .split(/(?<!B\.E|ss|vol|e\.g|i\.e|No|est)\.\s+|;\s+/i)
    .map(item => item.trim().replace(/\.$/, ''))
    .filter(Boolean);
}

function FindingRow({ finding, sourceById }: { finding: Finding; sourceById: ReadonlyMap<string, SourceReference> }) {
  const Icon = finding.relation === 'informational' && finding.status === 'pass' ? InfoIcon : finding.status === 'pass' ? CheckCircleIcon : finding.status === 'fail' ? XCircleIcon : WarningCircleIcon;
  /*
   * An informational row states what the model applied; it is not a test, so
   * it must not be dressed as a comparison or labelled a pass.
   *
   * "Applied" also has to mean an applied value. An evidence row carries no
   * measured number, so it can never be applied no matter how strongly its
   * evidence is read: the first screen said "Zoning evidence · Unconfirmed"
   * and badged it APPLIED in the same line. An evidence row now reads info
   * when the source supports it and unconfirmed when it does not.
   */
  const informational = finding.relation === 'informational';
  const badge = !informational
    ? finding.status === 'pass' ? 'model pass' : finding.status
    : finding.status === 'fail'
      ? 'fail'
      : finding.measured === null
        ? finding.status === 'pass' ? 'info' : 'unconfirmed'
        : finding.status === 'pass' ? 'applied' : 'unconfirmed';
  const measurement = finding.id === 'plot-validity' && finding.status === 'fail'
    ? 'Invalid boundary'
    : finding.status === 'unknown'
      // A row with nothing measured says so; a row with a number states the
      // number and that the model could not verify it, so the count in a
      // separation finding is visible without opening the row.
      ? finding.measured === null
        ? 'Needs verification'
        : `${quantity(finding.measured, finding.unit)} · needs verification`
      : comparisonQuantity(finding.measured, finding.limit, finding.unit, finding.relation);
  const style = informational && finding.status === 'pass' ? 'informational' : finding.status;
  const points = splitPointers(finding.explanation);
  return <details className={`finding ${style}`}>
    <summary><Icon weight="duotone" /><span><strong>{finding.label}</strong><small>{measurement}</small></span><span className="finding-label">{badge}</span></summary>
    <div className="finding-detail">
      <ul className="detail-points">{points.map((point, index) => <li key={index}>{point}.</li>)}</ul>
      {finding.sourceIds.map(id => { const source = sourceById.get(id); return source?.url ? <a key={id} href={source.url} target="_blank" rel="noreferrer">{source.title}<ArrowSquareOutIcon /></a> : <span className="source-id" key={id}>{source?.title ?? PROVENANCE_LABEL[id] ?? id}</span>; })}
    </div>
  </details>;
}

/**
 * Checks about the model, the inputs, or the evidence rather than about the
 * law. A lender reads a pass count as legal clearance, and these cannot give
 * it: "Rule source coverage 6 >= 1" and "Buildable area 2,106 m2 >= 0 m2" test
 * the software, and "Ground coverage 0.6x <= 0.6x" compares an input with
 * itself. They stay visible, in their own group, outside the headline count.
 */
// Two tabs can hold conflicting versions of one stored study at once, and
// the header must then state the choice in the reader's words: load the
// other tab's version, or keep editing here to replace it.
const CONFLICT_NOTICE = 'This study changed in another tab. Reload to load it, or keep editing here to replace it.';

const MODEL_CHECK_IDS = new Set([
  'buildable-area', 'candidate-count', 'candidate-feasibility', 'config-validity',
  'envelope-gfa', 'gfa-ledger', 'max-gfa', 'plot-area', 'plot-validity',
  'rule-source-coverage', 'rule-status', 'coverage', 'floor-count',
  'plot-evidence', 'road-width-evidence', 'plate-separated',
]);

/**
 * One concept's decision numbers, side by side on the card.
 *
 * The card used to lead with GFA and a floor count, so comparing two concepts
 * meant opening each one and reading its checklist. The four numbers a
 * feasibility decision turns on are the ones this row prints, and a concept
 * that cannot reach the requested storeys says so on its own card instead of
 * only in the selected concept's notes.
 */
function SchemeChoice({ scheme, index, active, targetFloors, onClick }: { scheme: Scheme; index: number; active: boolean; targetFloors: number; onClick: () => void }) {
  const failed = scheme.findings.filter(f => f.status === 'fail').length;
  const status = scheme.verdict === 'indeterminate' ? 'Evidence incomplete' : scheme.verdict === 'infeasible' ? 'No candidate fits' : scheme.verdict === 'noncompliant' ? `${failed} failed checks` : 'Screening pass';
  const coveragePercent = scheme.metrics.plotAreaM2 > 0 ? (100 * scheme.metrics.footprintAreaM2) / scheme.metrics.plotAreaM2 : 0;
  const capped = scheme.findings.some(finding => finding.id === 'floor-count' && finding.status === 'fail');
  return <button className={`scheme-choice ${active ? 'active' : ''}`} onClick={onClick} aria-pressed={active}>
    <span className="scheme-heading"><span className="scheme-number">0{index + 1}</span><span>{scheme.name}</span><span className="selection-mark" /></span>
    <span className="scheme-area">{number(scheme.metrics.grossFloorAreaM2)} <small>m² GFA</small></span>
    <span className="scheme-meta">{scheme.metrics.floors} {plural(scheme.metrics.floors, 'floor')} <span>·</span> {number(scheme.metrics.heightM, 1)} m <span>·</span> {status}</span>
    <span className="scheme-decisions">
      <span><b>{number(scheme.metrics.grossFloorAreaM2)}</b><small>m² GFA</small></span>
      <span><b>{number(scheme.metrics.far, 2)}×</b><small>FAR</small></span>
      <span><b>{number(coveragePercent)}%</b><small>coverage</small></span>
      <span><b>{number(scheme.metrics.osrPercent, 1)}%</b><small>OSR</small></span>
    </span>
    {capped && <span className="scheme-shortfall">Capped at {scheme.metrics.floors} of {targetFloors} floors</span>}
  </button>;
}

/**
 * The ledger is how a reader checks the headline, so its column has to add up
 * to the headline exactly.
 */
function FloorLedger({ scheme }: { scheme: Scheme }) {
  const areas = allocateRounded(scheme.floors.map(floor => floor.areaM2), 0);
  const total = areas.reduce((sum, area) => sum + area, 0);
  return <details className="floor-ledger">
    <summary>Floor area ledger <span>{scheme.floors.length} floors</span></summary>
    <table>
      <thead><tr><th>Floor</th><th>Elevation</th><th>Area</th></tr></thead>
      <tbody>{scheme.floors.map((floor, index) => <tr key={floor.level}>
        <td>{floor.level}</td><td>{number(floor.elevationM, 1)} m</td><td>{number(areas[index] ?? 0)} m²</td>
      </tr>)}</tbody>
      <tfoot><tr><th colSpan={2}>Total GFA</th><td>{number(total)} m²</td></tr></tfoot>
    </table>
    <small>Balanced to 1 m² so rows equal total GFA.</small>
  </details>;
}

/**
 * Export is the artefact an adviser forwards, so it has to carry the same
 * accounting the screen shows. The plot-area ledger and the zone determination
 * used to live only in the rendered panels: the JSON could not explain where
 * the land went, or where the zone numbers came from.
 */
function exportAssessment(scenario: Scenario, assessment: Assessment, siteContext: SiteContext) {
  const usableArea = breakdownUsableArea(scenario);
  const zoneResolution = assessment.findings.find(finding => finding.id === 'zone-plan-resolution');
  const report = {
    format: 'sitelens-assessment', schemaVersion: 1,
    note: 'Feasibility screening under stated assumptions. This is not a planning approval.',
    scenario, assessment,
    coordinates: {
      input: { crs: 'EPSG:4326', axisOrder: ['longitude', 'latitude'] },
      assessment: { crs: 'EPSG:32647', originLonLat: scenario.origin, originOperation: 'Subtract projected origin easting and northing', axisOrder: ['east', 'north'], units: 'metres' },
    },
    // The regions each rule takes from the study boundary, in local metres.
    usableArea: usableArea.ok
      ? { ok: true, plotAreaM2: usableArea.breakdown.plotAreaM2, regions: usableArea.breakdown.regions }
      : { ok: false, reason: usableArea.reason },
    // Where the zone numbers came from, and what the resolution actually said.
    zoneDetermination: {
      method: scenario.rules.zoneDetermination?.method ?? 'reference-profile',
      sourceIds: scenario.rules.zoneDetermination?.sourceIds ?? [],
      fallback: scenario.rules.zoneDetermination?.fallback ?? null,
      appliedProfile: {
        zoneCode: scenario.rules.zoneCode,
        status: scenario.rules.status,
        farMax: scenario.rules.farMax,
        osrMinPercent: scenario.rules.osrMinPercent,
        absoluteHeightM: scenario.rules.absoluteHeightM,
      },
      scenarioZoneEvidence: scenario.zoneEvidence,
      resolution: zoneResolution
        ? { status: zoneResolution.status, explanation: zoneResolution.explanation, sourceIds: zoneResolution.sourceIds }
        : null,
    },
    context: { id: siteContext.id, dataTimestamp: siteContext.dataTimestamp, sources: siteContext.sources, attribution: siteContext.attribution },
  };
  const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = `sitelens-${scenario.siteId}-assessment.json`; anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function App() {
  return <StudyWorkspace siteContext={silomContext} />;
}

function StudyWorkspace({ siteContext }: { siteContext: SiteContext }) {
  const baseScenario = useMemo(() => initialScenario(siteContext, referenceRules), [siteContext]);
  const [restored] = useState(() => restoreStudy(baseScenario, siteContext));
  const [scenario, setScenario] = useState(restored.scenario);
  const [schemeIndex, setSchemeIndex] = useState(restored.schemeIndex);
  const [lastSavedAt, setLastSavedAt] = useState(restored.savedAt);
  const [saveMessage, setSaveMessage] = useState(restored.message);
  const [edited, setEdited] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [view, setView] = useState<'3d' | 'plan' | 'street'>('3d');
  const [drawing, setDrawing] = useState(false);
  const [placing, setPlacing] = useState(false);
  // The two boundary modes are mutually exclusive; entering one leaves the other.
  const enterDrawing = () => { setView('plan'); setDrawing(true); setPlacing(false); };
  const enterPlacing = () => { setView('plan'); setPlacing(true); setDrawing(false); };
  const [miniExpanded, setMiniExpanded] = useState(false);
  /*
   * Where the plan is looking. Null means the plan frames the study, which is
   * what it does on load; a teleport replaces that with somewhere the reader
   * picked off the area map.
   */
  const [focus, setFocus] = useState<{ at: LonLat; name: string | null } | null>(null);
  /*
   * Picking a region off the area map is a statement of intent: work there.
   * Moving the plan and leaving the reader to find the Place button would make
   * them say it twice, so arriving somewhere and arming the placement are one
   * action. enterPlacing carries the mode switch, which keeps the drawing and
   * placing modes mutually exclusive here as everywhere else.
   */
  const teleport = (at: LonLat, name: string | null) => {
    setFocus({ at, name });
    setMiniExpanded(false);
    enterPlacing();
  };
  const [rightTab, setRightTab] = useState<'checks' | 'site' | 'constraints' | 'sources'>('checks');
  const [showEnvelope, setShowEnvelope] = useState(true);
  const [showContext, setShowContext] = useState(true);
  const [cameraReset, setCameraReset] = useState(0);
  /*
   * The orbit camera is the reader's frame, so it is kept above the canvas and
   * survives the unmount that a switch to Plan causes. Only Reset clears it.
   */
  const orbitPose = useRef<OrbitPose | null>(null);
  /* WebGL failure removes the scene, and with it the meaning of its layers. */
  const [sceneFallback, setSceneFallback] = useState(false);
  const [planReset, setPlanReset] = useState(0);
  const [planZoom, setPlanZoom] = useState(1);
  const [walker, setWalker] = useState<WalkerPose | null>(null);
  const [undoStack, setUndoStack] = useState<Scenario[]>([]);
  const [redoStack, setRedoStack] = useState<Scenario[]>([]);
  const scenarioRef = useRef(scenario);
  scenarioRef.current = scenario;
  const analysis = useAnalysis(scenario);
  const assessment = analysis.assessment;
  const scheme = assessment?.schemes[schemeIndex] ?? assessment?.schemes[0];
  /*
   * A recalculation keeps the last settled assessment on screen marked stale.
   * The massing, the envelope, and the concept cards therefore do not blink
   * empty on every slider step, and nothing that treats a result as an answer
   * (the export, the verdict, the save state) may ignore the flag.
   */
  const stale = analysis.stale;
  const sources = useMemo(() => [...scenario.rules.sources, ...siteContext.sources], [scenario.rules.sources, siteContext.sources]);
  const sourceById = useMemo(() => new Map(sources.map(item => [item.id, item])), [sources]);
  const presentLandUse = useMemo(() => {
    const counts = new Map<LandUseClass, number>();
    for (const area of siteContext.landUse ?? []) counts.set(area.class, (counts.get(area.class) ?? 0) + 1);
    return [...counts.entries()].sort((left, right) => right[1] - left[1]).map(([klass]) => klass);
  }, [siteContext.landUse]);
  /*
   * A reader who keeps working after the conflict notice has chosen this
   * tab's version, so any further edit ends the notice and saving may
   * resume. Selecting a concept is also a change worth saving: a reader
   * comparing the second concept must not reselect it after every reload,
   * even when the program itself is untouched.
   */
  const edit = useCallback((update: (current: Scenario) => Scenario) => {
    setEdited(true);
    setConflict(false);
    setScenario(current => {
      const next = update(current);
      if (next !== current) {
        setUndoStack(stack => [...stack.slice(-24), current]);
        setRedoStack([]);
      }
      return next;
    });
  }, []);
  const undo = useCallback(() => {
    setUndoStack(stack => {
      if (stack.length === 0) return stack;
      const previous = stack[stack.length - 1]!;
      const current = scenarioRef.current;
      setRedoStack(redo => [...redo.slice(-24), current]);
      setEdited(true);
      setConflict(false);
      setScenario(previous);
      return stack.slice(0, -1);
    });
  }, []);
  const redo = useCallback(() => {
    setRedoStack(stack => {
      if (stack.length === 0) return stack;
      const next = stack[stack.length - 1]!;
      const current = scenarioRef.current;
      setUndoStack(past => [...past.slice(-24), current]);
      setEdited(true);
      setConflict(false);
      setScenario(next);
      return stack.slice(0, -1);
    });
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = !!target && (target.isContentEditable || /^(input|textarea|select)$/i.test(target.tagName));
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'z' && !typing) {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if (typing || event.metaKey || event.ctrlKey || event.altKey || miniExpanded) return;
      if (event.key === '1') { setView('3d'); setDrawing(false); setPlacing(false); }
      else if (event.key === '2') { setView('plan'); }
      else if (event.key === '3') { setView('street'); setDrawing(false); setPlacing(false); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, miniExpanded]);
  const selectScheme = (index: number) => { setEdited(true); setConflict(false); setSchemeIndex(index); };
  const updateProgram = (patch: Partial<Program>) => edit(current => ({ ...current, program: { ...current.program, ...patch } }));
  const updatePlot = (plot: LonLat[]) => edit(current => ({ ...current, plot, plotEvidence: 'assumed' }));
  const inputFailure = assessment?.findings.find(finding => finding.status === 'fail' && ['plot-validity', 'config-validity', 'road-frontage'].includes(finding.id));
  /*
   * The status of the retained assessment is not a statement about the inputs
   * on screen while the worker is still evaluating them: a stale plot-validity
   * failure must not flash an error panel mid-drag.
   */
  const analysisError = analysis.error
    ?? (analysis.status === 'pending' ? null : inputFailure?.explanation ?? null);
  const ready = analysis.status === 'ready' && !stale && !inputFailure;
  const evidenceUnknown = assessment?.verdict === 'indeterminate';
  /*
   * Nothing is written until the reader changes something. Saving on mount
   * destroyed the very payload that had just been rejected: a corrupt saved
   * study was replaced by the example within 7 ms, behind a header that then
   * read "Saved on this device", so there was no sign anything had been lost
   * and nothing left to recover from.
   */
  const untouched = scenario === restored.scenario && schemeIndex === restored.schemeIndex && !edited;
  useEffect(() => {
    if (untouched || conflict) return;
    setSaveMessage('Saving study…');
    const timer = window.setTimeout(() => {
      const savedAt = saveStudy(scenario, schemeIndex);
      if (savedAt === null) return setSaveMessage('Local save unavailable');
      setLastSavedAt(savedAt);
      // A saved study that does not evaluate is still saved, and saying only
      // "Saved" next to a failing study reads as "all is well".
      setSaveMessage(inputFailure ? 'Saved on this device · needs attention' : 'Saved on this device');
    }, 400);
    return () => window.clearTimeout(timer);
  }, [scenario, schemeIndex, untouched, conflict, inputFailure]);
  /*
   * A reload inside the 400 ms debounce lost the last edit while the next page
   * said "Saved". Flush on the way out so the window cannot swallow a change.
   * A conflicting tab stops the flush too: this page must not cast the deciding
   * overwrite while the reader has not even seen the notice.
   */
  useEffect(() => {
    if (untouched || conflict) return;
    const flush = () => { saveStudy(scenario, schemeIndex); };
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, [scenario, schemeIndex, untouched, conflict]);
  /*
   * A stored concept index can outlive the study that produced it: the same
   * index then points past the end of a shorter concept list. Clamping keeps
   * a selection on screen, and the write that follows records the fallback so
   * the stale index cannot come back on the next load.
   */
  useEffect(() => {
    if (assessment && assessment.schemes.length > 0 && schemeIndex >= assessment.schemes.length) setSchemeIndex(0);
  }, [assessment, schemeIndex]);
  /*
   * localStorage is shared by every open tab, so a save made in a sibling tab
   * never updates this page's state; without this, whichever tab saves last
   * silently wins. The storage event names the shared key that changed, and
   * the write time says whether it is newer than this tab's last save. Only
   * then does the header tell the reader, because a merge must not be invented.
   */
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (!event.key || !studyStorageKeys(siteContext.id).includes(event.key)) return;
      const written = storedSavedAt(event.newValue, siteContext.id);
      if (written !== null && written > lastSavedAt) setConflict(true);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [siteContext.id, lastSavedAt]);

  const roadChoices = useMemo(() => {
    const center = ringCentroid(scenario.plot.map(p => project(p, scenario.origin)));
    return nearestFrontageRoads(siteContext, scenario.origin, center, 30);
  }, [scenario.plot, scenario.origin, siteContext]);

  const { findings, legalFindings, modelFindings, passCount, legalFailCount } = useMemo(() => {
    const unsorted = scheme
      ? [...scheme.findings, ...(assessment?.findings.filter(f => !scheme.findings.some(s => s.id === f.id)) ?? [])]
      : assessment?.findings ?? [];
    const sorted = [...unsorted].sort((a, b) => Number(a.status === 'pass') - Number(b.status === 'pass'));
    const legal = sorted.filter(finding => !MODEL_CHECK_IDS.has(finding.id));
    const model = sorted.filter(finding => MODEL_CHECK_IDS.has(finding.id));
    return {
      findings: sorted,
      legalFindings: legal,
      modelFindings: model,
      passCount: legal.filter(f => f.status === 'pass' && f.relation !== 'informational').length,
      legalFailCount: legal.filter(f => f.status === 'fail').length,
    };
  }, [scheme, assessment]);
  const floorCount = findings.find(f => f.id === 'floor-count');
  const shortfall = floorCount?.status === 'fail' ? floorCount.explanation : null;
  const tallerScheme = shortfall && scheme
    ? assessment?.schemes.find(other => other.metrics.floors > scheme.metrics.floors)
    : undefined;
  /*
   * A program the site cannot carry is the first thing the map should say.
   * The selected concept's floor count is the delivered number, and the target
   * is what the reader asked for, so both are named rather than implied.
   */
  const floorCap = scheme && shortfall
    ? { delivered: scheme.metrics.floors, target: scenario.program.targetFloors }
    : null;
  /*
   * FAR alone reads as headroom that does not exist: 4.2x against a 10x cap
   * looks like 58% left to build, but the coupled coverage and open-space
   * budget caps GFA far below the FAR allowance. The binding budget is stated
   * beside the ratio so the two numbers cannot be read apart.
   */
  const gfaBudget = assessment && scheme && assessment.maxGfaM2 > 0
    ? (() => {
        const farAllowanceM2 = scenario.rules.farMax * assessment.plotAreaM2;
        const usedPercent = (100 * scheme.metrics.grossFloorAreaM2) / assessment.maxGfaM2;
        const farBinds = farAllowanceM2 > 0
          && assessment.maxGfaM2 >= farAllowanceM2 - Math.max(1e-6, farAllowanceM2 * 1e-9);
        return { maxGfaM2: assessment.maxGfaM2, farAllowanceM2, usedPercent, farBinds };
      })()
    : null;
  const coveragePercent = scheme && scheme.metrics.plotAreaM2 > 0
    ? (100 * scheme.metrics.footprintAreaM2) / scheme.metrics.plotAreaM2
    : null;
  const saveAlert = conflict || /unavailable|could not be restored|needs attention/i.test(saveMessage);

  return <div className="app-shell">
    <header className="app-header">
      <a className="brand" href="#workspace" aria-label="SiteLens workspace"><CubeIcon weight="duotone" size={27} /><span>site<span>lens</span></span></a>
      <div className="header-divider" />
      <span className="header-location"><MapPinIcon /> Bangkok <span className="slash">/</span> Site feasibility</span>
      <div className="header-actions">
        <span className={`save-state ${saveAlert ? 'is-alert' : ''}`} role={saveAlert ? 'status' : undefined}>
          {conflict ? <>{CONFLICT_NOTICE} <button className="text-button inline-reload" onClick={() => window.location.reload()}>Reload</button></> : saveMessage}
        </span>
        <div className="history-controls" role="group" aria-label="Study history">
          <button className="icon-button" aria-label="Undo last study edit" title="Undo (Ctrl/Cmd+Z)" disabled={undoStack.length === 0} onClick={undo}><ArrowUUpLeftIcon /></button>
          <button className="icon-button" aria-label="Redo study edit" title="Redo (Shift+Ctrl/Cmd+Z)" disabled={redoStack.length === 0} onClick={redo}><ArrowUUpRightIcon /></button>
        </div>
        <button className="export-button" disabled={!ready || !assessment} onClick={() => assessment && exportAssessment(scenario, assessment, siteContext)}><DownloadSimpleIcon /> Export JSON</button>
      </div>
    </header>

    <main className="workspace" id="workspace">
      <aside className="inputs-pane" aria-label="Study inputs">
        <div className="study-heading"><div className="eyebrow">BANGKOK STUDY</div><h1>{siteContext.name}</h1><p>{siteContext.district} · Editable study boundary</p><p className="field-hint">Silom study area · synthetic boundaries, unverified zoning</p></div>
        <Section title="Site boundary" icon={<PathIcon />}>
          <label className="select-field"><span className="field-label">Example geometry</span><select aria-label="Example geometry" value={siteContext.presets.some(p => p.id === scenario.id && JSON.stringify(p.ring) === JSON.stringify(scenario.plot)) ? scenario.id : ''} onChange={event => {
            const preset = siteContext.presets.find(p => p.id === event.target.value); if (!preset) return;
            edit(current => ({ ...current, id: preset.id, plot: preset.ring, road: preset.road, plotEvidence: 'assumed' }));
            setFocus(null); setPlanZoom(1); setDrawing(false); setPlacing(false); setPlanReset(value => value + 1); setCameraReset(value => value + 1);
          }}><option value="" disabled>Custom study</option>{siteContext.presets.map(preset => <option key={preset.id} value={preset.id}>{preset.name}</option>)}</select></label>
          <div className="plot-metrics"><div><strong>{inputFailure?.id === 'plot-validity' ? 'Invalid' : assessment ? number(assessment.plotAreaM2) : '…'}</strong><span>m² study area</span></div><div><strong>{inputFailure?.id === 'plot-validity' ? 'Invalid' : assessment ? number(assessment.plotAreaM2 / 4) : '…'}</strong><span>square wah</span></div></div>
          <button className="outline-button full-width" onClick={enterDrawing}><PencilSimpleIcon /> Draw a new boundary</button>
          <button className="outline-button full-width" onClick={enterPlacing}><MapPinIcon /> Place a plot here</button>
          <details className="vertex-editor"><summary>Edit vertices <span>{scenario.plot.length} {plural(scenario.plot.length, 'point')}</span></summary><p>Longitude / latitude. Points follow the boundary in order.</p>
            {scenario.plot.map((p, index) => <div className="vertex-row" key={`${scenario.id}-${index}`}><span>{index + 1}</span>
              {([0, 1] as const).map(axis => <input key={`${axis}-${p[axis]}`} type="number" step="0.00001" aria-label={`Vertex ${index + 1} ${axis === 0 ? 'longitude' : 'latitude'}`} defaultValue={p[axis].toFixed(6)} onBlur={event => {
                const value = event.currentTarget.valueAsNumber;
                const min = siteContext.bbox[axis], max = siteContext.bbox[axis + 2]!;
                if (!Number.isFinite(value) || value < min || value > max) { event.currentTarget.value = p[axis].toFixed(6); return; }
                const next = [...scenario.plot]; const coordinate: [number, number] = [p[0], p[1]]; coordinate[axis] = value; next[index] = coordinate; updatePlot(next);
              }} />)}
              {/* A drawn shape is not final: a wrong corner has to be removable, and the ring needs three points to stay a ring. */}
              <button className="icon-button vertex-delete" aria-label={`Delete vertex ${index + 1}`} title="Delete this vertex" disabled={scenario.plot.length <= 3} onClick={() => updatePlot(scenario.plot.filter((_, keep) => keep !== index))}><XCircleIcon /></button>
            </div>)}
          </details>
        </Section>

        <Section title="Development program" icon={<BuildingsIcon />}>
          <div className="type-options" role="group" aria-label="Building type">
            {/*
              Choosing the use already in force is not an edit. The old handler
              wrote the use's default floor-to-floor height on every click, so
              a reader who had set 3.7 m and tapped the pressed button lost it.
            */}
            <button aria-pressed={scenario.program.use === 'condominium'} className={scenario.program.use === 'condominium' ? 'active' : ''} onClick={() => { if (scenario.program.use === 'condominium') return; updateProgram({ use: 'condominium', floorHeightM: 3.2 }); }}>Condominium</button>
            <button aria-pressed={scenario.program.use === 'office'} className={scenario.program.use === 'office' ? 'active' : ''} onClick={() => { if (scenario.program.use === 'office') return; updateProgram({ use: 'office', floorHeightM: 3.6 }); }}>Office</button>
          </div>
          <Slider label="Target storeys" value={scenario.program.targetFloors} min={1} max={30} suffix={plural(scenario.program.targetFloors, ' floor')} onChange={targetFloors => updateProgram({ targetFloors })} />
          <Slider label="Floor-to-floor" value={scenario.program.floorHeightM} min={2.8} max={4.5} step={0.1} suffix="m" onChange={floorHeightM => updateProgram({ floorHeightM })} />
          <Slider label="Target coverage" value={scenario.program.coverageRatio * 100} min={20} max={80} step={5} suffix="%" onChange={value => updateProgram({ coverageRatio: value / 100 })} />
        </Section>

        <Section title="Facing road" icon={<RulerIcon />}>
          <label className="select-field"><span className="field-label">Road segment</span><select aria-label="Facing road segment" value="current" onChange={event => {
            const road = roadChoices.find(r => r.id === event.target.value); if (!road) return;
            edit(current => ({ ...current, road: chooseFacingRoad(current.road, road, road.a, road.b) }));
          }}><option value="current">{scenario.road.name}</option>{roadChoices.map(road => <option key={road.id} value={road.id}>{road.name} · {number(road.distance)} m away</option>)}</select></label>
          <Slider label="Road reserve width" value={scenario.road.widthM} min={4} max={40} step={0.5} suffix="m" onChange={widthM => edit(current => ({ ...current, road: { ...current.road, widthM, evidence: 'assumed' } }))} hint="Assumed reserve — confirm legal width and public access." />
        </Section>

        <Section title="Reference constraints" icon={<StackIcon />}>
          {/*
            State where the zone came from, because that is the difference
            between an illustration and a reading. A single-sourced
            transcription must not read as a resolved published-plan zone.
          */}
          <div className="rule-identity"><span>{scenario.rules.zoneCode}</span><div><strong>{scenario.rules.title}</strong><small>{
            scenario.rules.zoneDetermination?.method === 'official-plan'
              ? 'Published BMA comprehensive plan layer'
              : 'Reference profile · unverified zone'
          }</small></div></div>
          <div className="rule-pair"><span title="Floor area ratio maximum">FAR maximum<strong>{number(scenario.rules.farMax, 1)}×</strong></span><span title="Open space ratio minimum: open space divided by gross floor area">OSR minimum<strong>{number(scenario.rules.osrMinPercent, 1)}%</strong></span></div>
          <Slider label="Boundary setback" value={scenario.rules.sideSetbackM} min={1} max={10} step={0.5} suffix="m" onChange={sideSetbackM => edit(current => ({ ...current, rules: { ...current.rules, sideSetbackM, status: 'reference' } }))} hint="Screening assumption; confirm openings." />
          <button className="text-button" onClick={() => setRightTab('sources')}>Inspect sources and scope <ArrowSquareOutIcon /></button>
        </Section>
        <button className="reset-study text-button" onClick={() => { edit(() => baseScenario); setSchemeIndex(0); setFocus(null); setPlanZoom(1); setDrawing(false); setPlacing(false); setCameraReset(value => value + 1); setPlanReset(value => value + 1); }}><ArrowClockwiseIcon /> Reset this study</button>
      </aside>

      <section className="map-pane" aria-label="Site visualization">
        <div className="canvas-container">
          {view !== 'plan' ? <ScenePanel context={siteContext} scenario={scenario} assessment={assessment} scheme={scheme} showEnvelope={showEnvelope} showContext={showContext} cameraReset={cameraReset} orbitPose={orbitPose} onFallback={setSceneFallback} onPlan={() => setView('plan')} mode={view === 'street' ? 'street' : '3d'} onWalk={setWalker} />
            : <PlanView key={`${scenario.id}-${planReset}`} context={siteContext} scenario={scenario} assessment={assessment} scheme={scheme} drawing={drawing} placing={placing} focus={focus} zoom={planZoom} onZoomChange={setPlanZoom} onFinishDrawing={() => setDrawing(false)} onFinishPlacing={() => { setPlacing(false); setFocus(null); }} onPlotChange={updatePlot} onPlace={(plot, road) => { setFocus(null); edit(current => ({ ...current, plot, road, plotEvidence: 'assumed' })); }} />}
        </div>
        <div className="map-hud">
          <div className="map-topbar"><div className="view-toggle" role="group" aria-label="Visualization mode"><button className={view === '3d' ? 'active' : ''} aria-pressed={view === '3d'} title="3D orbit view (1)" onClick={() => { setView('3d'); setDrawing(false); setPlacing(false); }}><CubeIcon />3D</button><button className={view === 'plan' ? 'active' : ''} aria-pressed={view === 'plan'} title="2D plan editor (2)" onClick={() => setView('plan')}><PathIcon />Plan</button><button className={view === 'street' ? 'active' : ''} aria-pressed={view === 'street'} title="Street walk view (3)" onClick={() => { setView('street'); setDrawing(false); setPlacing(false); }}><PersonSimpleWalkIcon />Street</button></div>
            <button className="icon-button floating" aria-label="Reset view" title="Reset camera and plan framing" onClick={() => { setFocus(null); setPlanZoom(1); setDrawing(false); setPlacing(false); setCameraReset(value => value + 1); setPlanReset(value => value + 1); }}><ArrowClockwiseIcon /></button></div>
          <div className="map-location"><MapPinIcon /><span>{siteContext.origin[1].toFixed(4)}° N, {siteContext.origin[0].toFixed(4)}° E</span>{view === 'plan' && <span className="north-indicator">N ↑</span>}</div>
          <div className="map-middle">
            <div className="map-hud-left">
              {/*
                Height envelope and existing context are 3D layers. With no
                WebGL scene they act on nothing, so they stand down with it
                instead of sitting on screen as switches that do nothing.
              */}
              {view !== 'plan' && !sceneFallback && <div className="layer-controls">
                <div className="layer-toggles">
                  <label><input type="checkbox" checked={showEnvelope} onChange={event => setShowEnvelope(event.target.checked)} /><span className="legend-line" />Height envelope</label>
                  <label><input type="checkbox" checked={showContext} onChange={event => setShowContext(event.target.checked)} /><BuildingsIcon />Existing context</label>
                </div>
                <ul className="layer-swatches" aria-label="Scene symbol key">
                  <li className={!showContext ? 'is-muted' : undefined}><span className="swatch-fill" style={{ background: '#5a6a72' }} />Existing (est.)</li>
                  <li><span className="swatch-fill" style={{ background: '#e8b779' }} />Facing road</li>
                  <li className={!showContext ? 'is-muted' : undefined}><span className="swatch-fill" style={{ background: '#8a7a63' }} />Clipped</li>
                  <li className={!showContext ? 'is-muted' : undefined}><span className="swatch-outline" />Replaced</li>
                </ul>
                {!!presentLandUse.length && <ul className="mini-map-legend layer-land-use-legend" aria-label="Mapped land-use legend">
                  {presentLandUse.map(klass => (
                    <li key={klass}><span style={{ background: LAND_USE_COLOR[klass] }} />{LAND_USE_LABEL[klass]}</li>
                  ))}
                </ul>}
                <small>Ground colours follow the map's land-use legend (mapped uses, not legal zones); unmapped land is blank.</small>
              </div>}
              <MiniMap context={siteContext} plot={scenario.plot} walker={view === 'street' ? walker : null}
                expanded={miniExpanded} onToggleExpand={() => setMiniExpanded(value => !value)} onTeleport={teleport} />
            </div>
            <div className="map-hud-center">
              {view === 'street' && <div className="street-hud">
                <strong>{walker?.street ?? 'Off the mapped network'}</strong>
                <span>Hold to walk · drag to look up/around · two-finger slide · arrows or WASD/QE</span>
              </div>}
            </div>
            <div className="map-hud-right">
              <div className={`map-status ${floorCap ? 'is-capped' : ''}`} aria-live="polite">
                {analysis.status === 'pending' ? <><span className="working-indicator" />Recalculating</>
                  : analysisError ? <><WarningCircleIcon />Study needs attention</>
                  : floorCap
                    ? <><InfoIcon />Model updated · Capped at {floorCap.delivered} of {floorCap.target} floors</>
                    : <><CheckCircleIcon />Model updated</>}
              </div>
              {view === 'plan' && <div className="plan-zoom">
                <button className="icon-button" aria-label="Zoom in on plan" onClick={() => setPlanZoom(value => Math.min(PLAN_MAX_ZOOM, value * 1.25))}><PlusIcon /></button>
                <button className="icon-button" aria-label="Zoom out on plan" onClick={() => setPlanZoom(value => Math.max(PLAN_MIN_ZOOM, value / 1.25))}><MinusIcon /></button>
              </div>}
            </div>
          </div>
          <div className="map-bottom">
            {!drawing && !placing && <div className="scheme-strip" aria-label="Concept designs" data-stale={stale ? 'true' : undefined}>
              {assessment?.schemes.length ? assessment.schemes.map((candidate, index) => <SchemeChoice key={candidate.id} scheme={candidate} index={index} active={scheme?.id === candidate.id} targetFloors={scenario.program.targetFloors} onClick={() => selectScheme(index)} />)
                : analysis.status === 'pending' ? <><div className="scheme-skeleton" /><div className="scheme-skeleton" /></>
                : !analysisError ? <div className="empty-designs"><WarningCircleIcon /><strong>No usable concept fits these inputs.</strong><p>Adjust the boundary, road, or building program and inspect the findings.</p></div> : null}
            </div>}
            <div className="map-caption"><span>{view === 'street' ? 'Hold to walk · drag to look · two-finger slide · Q/E tilt' : view === '3d' ? 'Drag to orbit · right-drag to pan · scroll to zoom' : drawing ? 'Drag to pan · click point 1 or Enter to finish · Escape to cancel' : placing ? 'Click to place near a road · drag to pan · Escape to cancel' : 'Drag vertices to reshape · drag map to pan · pinch or Ctrl-scroll to zoom'}</span><span><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a> · <a href={`${import.meta.env.BASE_URL}data/NOTICE.md`}>ODbL / data</a></span></div>
          </div>
        </div>
        {analysisError && <div className="map-error" role="alert"><WarningCircleIcon /><div><strong>Unable to evaluate this study</strong><p>{analysisError}</p><button className="text-button" onClick={() => setView('plan')}>Inspect the plan <ArrowDownIcon /></button></div></div>}
      </section>

      <aside className="audit-pane" aria-label="Assessment and sources">
        <div className="audit-tabs" role="group" aria-label="Assessment panel">
          <button className={rightTab === 'checks' ? 'active' : ''} aria-pressed={rightTab === 'checks'} onClick={() => setRightTab('checks')}><CheckCircleIcon />Assessment</button>
          <button className={rightTab === 'site' ? 'active' : ''} aria-pressed={rightTab === 'site'} onClick={() => setRightTab('site')}><MapPinIcon />Site</button>
          <button className={rightTab === 'constraints' ? 'active' : ''} aria-pressed={rightTab === 'constraints'} onClick={() => setRightTab('constraints')}><WarningCircleIcon />Constraints</button>
          <button className={rightTab === 'sources' ? 'active' : ''} aria-pressed={rightTab === 'sources'} onClick={() => setRightTab('sources')}><FileTextIcon />Sources</button>
        </div>
        {rightTab === 'checks' ? <>
          <div className="assessment-heading"><span className="eyebrow">FEASIBILITY SCREENING</span><h2>{scheme?.name ?? 'Your site, evaluated'}</h2></div>
          {/*
            Only a legal failure may claim the design fails. A program that the
            site cannot carry is reported by the shortfall notice instead; it
            breaks no regulation and must not colour the screening result.
          */}
          <div className={`verdict-note ${legalFailCount ? 'has-failure' : ''}`}><WarningCircleIcon weight="duotone" /><div><strong>{legalFailCount ? 'Some checks fail' : evidenceUnknown ? 'Evidence incomplete' : !ready ? 'Analysis pending' : assessment?.verdict === 'infeasible' ? 'No feasible design' : 'Screening result'}</strong><p>{legalFailCount ? 'Failed constraints flagged below.' : 'Reference profile only — confirm parcel, zone, and road access.'}</p></div></div>
          {scheme && <div className="metrics-ledger" data-stale={stale ? 'true' : undefined} aria-busy={analysis.status === 'pending'}><div className="gfa-total"><span>Gross floor area</span><strong>{number(scheme.metrics.grossFloorAreaM2)}<small>m²</small></strong>
              {/*
                The storey slider is a request, not a result. When the site
                cannot carry it, the difference is the single most important
                thing on this screen and must not be left to a checklist row.
              */}
              {shortfall && <div className="shortfall" role="status">
                <WarningCircleIcon weight="duotone" />
                <ul className="shortfall-points">
                  {splitPointers(shortfall).map((point, index) => <li key={index}>{point}.</li>)}
                  {tallerScheme && <li>{tallerScheme.name} reaches {tallerScheme.metrics.floors} {plural(tallerScheme.metrics.floors, 'floor')} at {number(tallerScheme.metrics.heightM, 1)} m.</li>}
                </ul>
              </div>}
            </div>
            <dl>
              {/*
                The FAR ratio is printed with the budget that actually binds.
              */}
              <div>
                <dt>Floor area ratio (FAR)</dt>
                <dd>{number(scheme.metrics.far, 2)}× <span>/ {scenario.rules.farMax}×</span>
                  {gfaBudget && <small className="metric-budget" data-far-binding={gfaBudget.farBinds ? 'true' : 'false'}>
                    {number(gfaBudget.usedPercent)}% of {number(gfaBudget.maxGfaM2)} m² budget · {gfaBudget.farBinds ? 'FAR binds' : 'coverage/OSR cap'}
                  </small>}
                </dd>
              </div>
              <div><dt>Building height</dt><dd>{number(scheme.metrics.heightM, 1)} m <span>· {scheme.metrics.floors} {plural(scheme.metrics.floors, 'floor')}</span></dd></div>
              <div>
                <dt>Ground coverage</dt>
                <dd>{number(scheme.metrics.footprintAreaM2)} m² <span>· {number(coveragePercent ?? 0)}% / {number(scenario.program.coverageRatio * 100)}% cap</span></dd>
              </div>
              <div><dt>Open space</dt><dd>{number(scheme.metrics.openSpaceM2)} m²</dd></div>
              <div><dt>Open space ratio (OSR)</dt><dd>{number(scheme.metrics.osrPercent, 1)}% <span>open space ÷ GFA</span></dd></div>
            </dl>
            {assessment && <UsableArea assessment={assessment} scenario={scenario} sources={sources} />}
          </div>}
          <div className="checklist-heading"><h3>Constraint checklist</h3><span>{passCount} model pass{legalFailCount > 0 ? ` · ${legalFailCount} fail` : ''}</span></div>
          <div className="findings">{legalFindings.map(finding => <FindingRow key={finding.id} finding={finding} sourceById={sourceById} />)}{!findings.length && <p className="empty-findings">{analysis.error ? 'Resolve the geometry error to evaluate constraints.' : 'Findings appear after the study is evaluated.'}</p>}</div>
          {!!modelFindings.length && <details className="model-checks" open={modelFindings.some(f => f.status === 'fail')}>
            <summary>Model and input checks <span>{modelFindings.length}</span></summary>
            <p>Input and evidence checks only; not legal clearances.</p>
            {modelFindings.map(finding => <FindingRow key={finding.id} finding={finding} sourceById={sourceById} />)}
          </details>}
          {scheme && <FloorLedger scheme={scheme} />}
          {!!assessment?.warnings.length && <details className="assessment-warnings"><summary><InfoIcon />Assumptions and limitations</summary><ul>{assessment.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></details>}
        </> : rightTab === 'site' ? <div className="site-tab-content">
          <AreaCharacter plot={scenario.plot} origin={scenario.origin} landUse={siteContext.landUse} use={scenario.program.use} />
          <NeighbourhoodPanel plot={scenario.plot} origin={scenario.origin} />
        </div> : rightTab === 'constraints' ? <div className="constraints-tab-content">
          <ConstraintPanel plot={scenario.plot} origin={scenario.origin} targetFloors={scenario.program.targetFloors} floorHeightM={scenario.program.floorHeightM} landUse={siteContext.landUse} use={scenario.program.use} />
        </div> : <div className="sources-content">
          <div className="assessment-heading"><span className="eyebrow">SOURCES</span><h2>Every input has a source.</h2></div>
          <h3 className="source-section-title">1. Governing rules &amp; zoning</h3>
          <ul className="source-list">{scenario.rules.sources.map(source => <SourceLink key={source.id} source={source} />)}</ul>
          <h3 className="source-section-title">2. Site &amp; map context</h3>
          <div className="data-summary"><EyeIcon /><div><strong>{number(siteContext.buildings.length)} buildings · {number(siteContext.roads.length)} roads</strong><span>Snapshot {siteContext.dataTimestamp.slice(0, 10)} · estimated heights &amp; widths</span></div></div>
          <ul className="source-list">{siteContext.sources.map(source => <SourceLink key={source.id} source={source} />)}</ul>
          <details className="scope-notes"><summary>3. Coverage boundary <span>{scenario.rules.scopeNotes.length}</span></summary><ul>{scenario.rules.scopeNotes.map((note, i) => <li key={i}>{note}</li>)}</ul></details>
        </div>}
        <div className="audit-footer"><InfoIcon /><p>Early screening only. Confirm parcel, zone, and rules before a development decision.</p></div>
      </aside>
    </main>
  </div>;
}
