import { useMemo } from 'react';
import type { Assessment, Scenario, SourceReference } from '@sitelens/domain';
import { breakdownUsableArea, type UsableAreaRegion } from '@sitelens/engine';
import { PROVENANCE_LABEL } from './format';
import { allocateRounded } from './ledger';

/**
 * The plot decomposed into the region each rule takes. The column must add up
 * to the plot area, so the displayed values are allocated with the same
 * rounding balance the floor ledger uses; the remainder row carries the
 * sub-display residue instead of letting it disappear into another row.
 */
export type { UsableAreaRegion };

const REGION_COLORS: Record<UsableAreaRegion['id'], string> = {
  buildable: '#a8d18b',
  'road-reserve': '#e0b991',
  'road-setback': '#d1905c',
  'side-setback': '#7fa8b8',
  remainder: '#f0a195',
};

const MIN_VISIBLE_AREA_M2 = 1e-6;

/**
 * Below this share of the plot a bar segment is under two pixels at 320 px
 * wide: a hairline artefact, not land a reader can see. The row still lists
 * the region; only the decorative bar skips it.
 */
const BAR_MIN_PERCENT = 0.5;

/**
 * Regions the panel shows. A rule that took nothing is dropped so the bar can
 * never draw a zero-width segment. The remainder stays whenever it is not
 * exactly zero: it is the row that keeps the column honest.
 */
export function visibleRegions(regions: readonly UsableAreaRegion[]): UsableAreaRegion[] {
  return regions.filter((region) =>
    region.id === 'remainder' ? region.areaM2 !== 0 : region.areaM2 > MIN_VISIBLE_AREA_M2,
  );
}

/** One decimal always, so summed rows read identically to the total. */
function display1(value: number): string {
  const normalized = Object.is(value, -0) ? 0 : value;
  return new Intl.NumberFormat('en', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(normalized);
}

export function UsableArea({ assessment, scenario, sources }: {
  assessment: Assessment;
  scenario: Scenario;
  sources: readonly SourceReference[];
}) {
  // breakdownUsableArea depends only on plot geometry, road, setback, and rule sources;
  // keying on those fields prevents program sliders from stalling the main thread.
  const result = useMemo(
    () => breakdownUsableArea(scenario),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scenario.plot, scenario.origin, scenario.road, scenario.rules.sideSetbackM, scenario.rules.sources],
  );
  const sourceById = useMemo(
    () => new Map(sources.map(item => [item.id, item])),
    [sources],
  );
  if (!assessment) return null;
  if (!result.ok) {
    return <p className="usable-unavailable">The plot breakdown is unavailable: {result.reason}</p>;
  }
  const { regions, plotAreaM2 } = result.breakdown;
  const shown = visibleRegions(regions);
  if (shown.length === 0) return null;
  // Balance the rounding across rows the way the floor ledger does, so the
  // reader who adds the printed column gets the printed total.
  const areas = allocateRounded(shown.map((region) => region.areaM2), 1);
  const percents = allocateRounded(shown.map((region) => region.percentOfPlot), 1);
  const totalM2 = areas.reduce((sum, area) => sum + area, 0);
  const totalPercent = percents.reduce((sum, percent) => sum + percent, 0);
  const barRegions = shown.filter((region) => region.percentOfPlot >= BAR_MIN_PERCENT);
  return <section className="usable-area" aria-label="Plot area breakdown">
    <h3>Where the plot area goes</h3>
    <div className="usable-bar" aria-hidden="true">
      {barRegions.map((region) => <span key={region.id} style={{
        backgroundColor: REGION_COLORS[region.id],
        flexBasis: `${(100 * region.areaM2) / plotAreaM2}%`,
      }} />)}
    </div>
    <ol className="usable-rows">{shown.map((region, index) => <li key={region.id} className={region.id === 'remainder' ? 'is-residual' : undefined}>
      <span className="usable-chip" style={{ backgroundColor: REGION_COLORS[region.id] }} aria-hidden="true" />
      <span className="usable-label">{region.label}</span>
      <span className="usable-value">{display1(areas[index] ?? 0)}<small>m²</small><em>{display1(percents[index] ?? 0)}%</em></span>
      <p className="usable-cause">{region.cause}</p>
      <span className="usable-source">{region.sourceIds.map(id => {
        const source = sourceById.get(id);
        return source?.url
          ? <a key={id} href={source.url} target="_blank" rel="noreferrer">{source.title}</a>
          : <span className="usable-source-id" key={id}>{source?.title ?? PROVENANCE_LABEL[id] ?? id}</span>;
      })}</span>
    </li>)}</ol>
    <p className="usable-sum">{areas.map((area, index) => {
      const key = shown[index]!.id;
      // The remainder can carry a negative closure when the millimetre grid
      // rounds a boundary outward, so a negative row reads "- 0.1" instead
      // of collapsing into an impossible "+ -0.1".
      return index === 0
        ? <span key={key} data-part={area}>{display1(area)}</span>
        : area < 0
          ? <span key={key} data-part={area}> − {display1(-area)}</span>
          : <span key={key} data-part={area}> + {display1(area)}</span>;
    })} = <strong data-total={totalM2}>{display1(totalM2)} m²</strong></p>
    <p className="usable-balance">Region percentages sum to {display1(totalPercent)}%. Areas are shown to one decimal with the rounding balanced across rows, so the column equals the plot area.</p>
  </section>;
}
