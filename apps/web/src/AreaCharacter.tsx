import { useMemo } from 'react';
import type { Bounds2, BuildingUse, LandUseArea, LandUseClass, LonLat, Point2 } from '@sitelens/domain';
import { pointInRing, project, ringBounds, ringCentroid } from '@sitelens/engine';
import { number } from './format';
import { allocateRounded } from './ledger';
import { LAND_USE_COLOR as CLASS_COLOR, LAND_USE_LABEL as CLASS_LABEL } from './land-use-style';
import { SpatialGrid } from './spatial-index';

/**
 * What kind of place this is: residential, commercial, or neither clearly.
 *
 * The land-use layer was drawn on both maps and read nowhere. A reader could
 * see that the blocks around a plot were blue or amber without the model ever
 * saying what that meant for the thing they were proposing to build, which is
 * the first question anyone asks about a site: who lives and works here now.
 *
 * The share is measured, not eyeballed. A grid is sampled across a disc around
 * the study and each sample is classified by the mapped region containing it,
 * so unmapped land counts as unmapped rather than vanishing from the
 * denominator. That matters in Silom, where most land carries no landuse tag
 * at all: a share computed over mapped land only would read 100% commercial
 * off three tagged blocks and call it the character of the neighbourhood.
 */

/** The surroundings a person walks through, not the whole study area. */
export const CHARACTER_RADIUS_M = 300;
/** Grid pitch. 10 m resolves a building; finer buys precision the layer lacks. */
export const SAMPLE_PITCH_M = 10;
/** Below this share of mapped samples, no class can claim to characterise. */
export const DOMINANCE_SHARE = 0.5;
/** Mapped share below this leaves the question genuinely unanswered. */
export const MIN_MAPPED_SHARE = 0.15;

export type Character = 'residential' | 'commercial' | 'mixed' | 'unmapped';

export interface CharacterReading {
  /** Share of every sample, mapped or not, by class. Sums with unmapped to 1. */
  shares: { klass: LandUseClass; share: number }[];
  /** Share of all samples falling on land carrying no land-use tag. */
  unmappedShare: number;
  /** Share of all samples on residential land. */
  residentialShare: number;
  /** Commercial and retail together: both are trade, and the split is noisy. */
  commercialShare: number;
  character: Character;
  samples: number;
}

interface ProjectedLandUseRegion {
  order: number;
  klass: LandUseClass;
  ring: Point2[];
  bounds: Bounds2;
}

const landUseGridCache = new WeakMap<
  readonly LandUseArea[],
  Map<string, SpatialGrid<ProjectedLandUseRegion>>
>();

function getLandUseGrid(
  landUse: readonly LandUseArea[],
  origin: LonLat,
): SpatialGrid<ProjectedLandUseRegion> {
  const originKey = `${origin[0]},${origin[1]}`;
  let byOrigin = landUseGridCache.get(landUse);
  if (!byOrigin) {
    byOrigin = new Map();
    landUseGridCache.set(landUse, byOrigin);
  }
  const cached = byOrigin.get(originKey);
  if (cached) return cached;
  const grid = new SpatialGrid<ProjectedLandUseRegion>(50);
  landUse.forEach((area, order) => {
    const outer = area.rings[0];
    if (!outer || outer.length < 3) return;
    const ring = outer.map(point => project(point, origin));
    const bounds = ringBounds(ring);
    if (!bounds) return;
    grid.insert(bounds, { order, klass: area.class, ring, bounds });
  });
  if (byOrigin.size >= 8) byOrigin.clear();
  byOrigin.set(originKey, grid);
  return grid;
}

/**
 * Sample the disc and classify each point via a cached spatial grid so
 * boundary drags never re-project 184 land-use rings or scan linearly.
 */
export function readCharacter(
  plot: LonLat[],
  origin: LonLat,
  landUse: readonly LandUseArea[],
  radiusM: number = CHARACTER_RADIUS_M,
): CharacterReading {
  const empty: CharacterReading = {
    shares: [], unmappedShare: 1, residentialShare: 0, commercialShare: 0,
    character: 'unmapped', samples: 0,
  };
  if (!plot.length) return empty;
  const { x: cx, y: cy } = ringCentroid(plot.map(point => project(point, origin)));
  const grid = getLandUseGrid(landUse, origin);

  const counts = new Map<LandUseClass, number>();
  let samples = 0;
  let unmapped = 0;
  const steps = Math.floor(radiusM / SAMPLE_PITCH_M);
  for (let ix = -steps; ix <= steps; ix += 1) {
    for (let iy = -steps; iy <= steps; iy += 1) {
      const dx = ix * SAMPLE_PITCH_M;
      const dy = iy * SAMPLE_PITCH_M;
      if (dx * dx + dy * dy > radiusM * radiusM) continue;
      samples += 1;
      const sample: Point2 = { x: cx + dx, y: cy + dy };
      const candidates = grid.queryPoint(sample);
      let hitOrder = Number.POSITIVE_INFINITY;
      let hit: LandUseClass | null = null;
      for (const region of candidates) {
        if (region.order >= hitOrder) continue;
        const b = region.bounds;
        if (sample.x < b.minX || sample.x > b.maxX || sample.y < b.minY || sample.y > b.maxY) continue;
        if (!pointInRing(sample, region.ring)) continue;
        hitOrder = region.order;
        hit = region.klass;
      }
      if (hit === null) unmapped += 1;
      else counts.set(hit, (counts.get(hit) ?? 0) + 1);
    }
  }
  if (!samples) return empty;

  const shares = [...counts.entries()]
    .map(([klass, count]) => ({ klass, share: count / samples }))
    .sort((left, right) => right.share - left.share);
  const residentialShare = (counts.get('residential') ?? 0) / samples;
  const commercialShare = ((counts.get('commercial') ?? 0) + (counts.get('retail') ?? 0)) / samples;
  const unmappedShare = unmapped / samples;
  const mappedShare = 1 - unmappedShare;
  /*
   * Dominance is judged against mapped land, because that is the only land the
   * question can be asked of; whether enough of it is mapped to ask at all is
   * a separate gate, and failing it returns 'unmapped' rather than a verdict
   * resting on a handful of samples.
   */
  const character: Character = mappedShare < MIN_MAPPED_SHARE ? 'unmapped'
    : residentialShare / mappedShare >= DOMINANCE_SHARE ? 'residential'
    : commercialShare / mappedShare >= DOMINANCE_SHARE ? 'commercial'
    : 'mixed';
  return { shares, unmappedShare, residentialShare, commercialShare, character, samples };
}

export interface CharacterLegendRow {
  /** Class label the row prints; the unmapped band is its own row. */
  key: string;
  /** Balanced whole percentage, so the legend column sums to exactly 100. */
  percent: number;
}

/**
 * Legend shares as whole percentages that sum to exactly 100.
 *
 * Each share was rounded on its own, so the printed column could read
 * 47% + 26% + 26% = 99% beside a bar that closes at 100: a reader checking
 * the panel found arithmetic that does not add up. The rounding is balanced
 * with the same largest-remainder allocation the floor and plot ledgers use.
 */
export function legendShares(reading: CharacterReading): CharacterLegendRow[] {
  const rows = [
    ...reading.shares.map(item => ({ key: item.klass as string, share: item.share })),
    { key: 'unmapped', share: reading.unmappedShare },
  ];
  const percents = allocateRounded(rows.map(row => row.share * 100), 0);
  return rows.map((row, index) => ({ key: row.key, percent: percents[index] ?? 0 }));
}

const CHARACTER_HEADLINE: Record<Character, string> = {
  residential: 'Mostly residential',
  commercial: 'Mostly commercial',
  mixed: 'Mixed use',
  unmapped: 'Too little mapped to say',
};

/**
 * Whether the program suits its surroundings. This is a prompt, not a rule:
 * an office among homes is a planning conversation, not a breach, and the
 * panel must not let a reader mistake the two. Nothing here touches the
 * verdict.
 */
export function programFit(use: BuildingUse, character: Character): string | null {
  if (character === 'unmapped') return null;
  if (use === 'condominium' && character === 'commercial') {
    return 'Homes proposed in a mostly commercial block. Expect trading hours, servicing and night-time noise next door, and check the residential amenity the market here expects.';
  }
  if (use === 'office' && character === 'residential') {
    return 'Offices proposed among homes. Expect scrutiny of traffic, parking and overlooking, and confirm the use is accepted on this land.';
  }
  if (use === 'condominium' && character === 'residential') {
    return 'Homes among homes: the surrounding use matches the program.';
  }
  if (use === 'office' && character === 'commercial') {
    return 'Offices in a commercial block: the surrounding use matches the program.';
  }
  return 'Mixed surroundings, so neighbouring use cuts both ways. Check what adjoins each boundary rather than the block as a whole.';
}

export interface AreaCharacterProps {
  plot: LonLat[];
  origin: LonLat;
  landUse: readonly LandUseArea[];
  use: BuildingUse;
  radiusM?: number;
}

export function AreaCharacter({ plot, origin, landUse, use, radiusM = CHARACTER_RADIUS_M }: AreaCharacterProps) {
  const reading = useMemo(
    () => readCharacter(plot, origin, landUse, radiusM),
    [plot, origin, landUse, radiusM],
  );
  const fit = programFit(use, reading.character);
  // One balanced allocation feeds the halves, the bar label, and the legend,
  // so every printed share agrees with the column that sums to 100%.
  const legend = legendShares(reading);
  const percentOf = (key: string) => legend.find(row => row.key === key)?.percent ?? 0;
  const residentialPercent = percentOf('residential');
  const commercialPercent = percentOf('commercial') + percentOf('retail');
  const percent = (whole: number) => `${number(whole)}%`;
  return <section className="area-character" aria-label="Surrounding land-use character" data-character={reading.character}>
    <div className="neighbourhood-heading"><span className="eyebrow">SURROUNDINGS</span><h2>{CHARACTER_HEADLINE[reading.character]}</h2></div>
    <p className="neighbourhood-intro">
      Mapped land use within {number(radiusM)} m of the study, sampled on a {SAMPLE_PITCH_M} m grid.
    </p>
    <div className="character-split">
      <div className="character-half" data-side="residential">
        <span className="character-swatch" style={{ background: CLASS_COLOR.residential }} />
        <strong>{percent(residentialPercent)}</strong>
        <span>Residential</span>
      </div>
      <div className="character-half" data-side="commercial">
        <span className="character-swatch" style={{ background: CLASS_COLOR.commercial }} />
        <strong>{percent(commercialPercent)}</strong>
        <span>Commercial &amp; retail</span>
      </div>
    </div>
    {/*
      A single bar of the whole disc, unmapped land included as its own band.
      Dropping it would rebase every share onto mapped land and make three
      tagged blocks look like a whole neighbourhood.
    */}
    <div className="character-bar" role="img"
      aria-label={`${reading.shares.map((item, index) => `${CLASS_LABEL[item.klass]} ${percent(legend[index]?.percent ?? 0)}`).join(', ')}${reading.shares.length ? ', ' : ''}unmapped ${percent(percentOf('unmapped'))}`}>
      {reading.shares.map(item => <span key={item.klass}
        style={{ width: `${item.share * 100}%`, background: CLASS_COLOR[item.klass] }} />)}
      <span className="character-unmapped" style={{ width: `${reading.unmappedShare * 100}%` }} />
    </div>
    <ul className="character-legend">
      {reading.shares.map((item, index) => <li key={item.klass}>
        <span style={{ background: CLASS_COLOR[item.klass] }} />{CLASS_LABEL[item.klass]}<strong>{percent(legend[index]?.percent ?? 0)}</strong>
      </li>)}
      <li><span className="character-unmapped" />Unmapped<strong>{percent(percentOf('unmapped'))}</strong></li>
    </ul>
    {fit && <p className="character-fit" data-fit={reading.character}>{fit}</p>}
    <p className="neighbourhood-note">
      Volunteer-contributed OpenStreetMap land use, never a zoning determination: the zone that governs
      this plot is in the constraint checklist. Unmapped land is land nobody has tagged, not vacant land.
    </p>
  </section>;
}
