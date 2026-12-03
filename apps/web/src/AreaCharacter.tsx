import { useMemo } from 'react';
import type { LandUseArea, LandUseClass, LonLat, BuildingUse } from '@sitelens/domain';
import { project } from '@sitelens/engine';
import { number } from './format';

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

const ringContains = (ring: readonly { x: number; y: number }[], px: number, py: number): boolean => {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
    const a = ring[index]!;
    const b = ring[previous]!;
    if ((a.y > py) !== (b.y > py) && px < ((b.x - a.x) * (py - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
};

/**
 * Sample the disc and classify each point. Regions are reduced to projected
 * rings with a bounding box first: without the box this is every sample
 * against all 1,828 mapped regions, and the panel would stall the frame on
 * every boundary drag.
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
  let cx = 0;
  let cy = 0;
  for (const point of plot) {
    const local = project(point, origin);
    cx += local.x;
    cy += local.y;
  }
  cx /= plot.length;
  cy /= plot.length;

  const regions = landUse.flatMap(area => {
    const outer = area.rings[0];
    if (!outer || outer.length < 3) return [];
    const ring = outer.map(point => project(point, origin));
    let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
    for (const point of ring) {
      if (point.x < minX) minX = point.x;
      if (point.x > maxX) maxX = point.x;
      if (point.y < minY) minY = point.y;
      if (point.y > maxY) maxY = point.y;
    }
    // Only regions that reach the disc can classify any sample in it.
    if (maxX < cx - radiusM || minX > cx + radiusM || maxY < cy - radiusM || minY > cy + radiusM) return [];
    return [{ klass: area.class, ring, minX, minY, maxX, maxY }];
  });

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
      const px = cx + dx;
      const py = cy + dy;
      let hit: LandUseClass | null = null;
      for (const region of regions) {
        if (px < region.minX || px > region.maxX || py < region.minY || py > region.maxY) continue;
        if (!ringContains(region.ring, px, py)) continue;
        hit = region.klass;
        break;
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

const CLASS_LABEL: Record<LandUseClass, string> = {
  residential: 'Residential',
  commercial: 'Commercial',
  retail: 'Retail',
  industrial: 'Industrial',
  civic: 'Civic',
  green: 'Open space',
  other: 'Other',
};

const CLASS_COLOR: Record<LandUseClass, string> = {
  residential: '#6b8fb5',
  commercial: '#c9975a',
  retail: '#c57060',
  industrial: '#9080a8',
  civic: '#75a396',
  green: '#6f9463',
  other: '#5d6a73',
};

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
  const percent = (share: number) => `${number(share * 100, share < 0.01 && share > 0 ? 1 : 0)}%`;
  return <section className="area-character" aria-label="Surrounding land-use character" data-character={reading.character}>
    <div className="neighbourhood-heading"><span className="eyebrow">SURROUNDINGS</span><h2>{CHARACTER_HEADLINE[reading.character]}</h2></div>
    <p className="neighbourhood-intro">
      Mapped land use within {number(radiusM)} m of the study, sampled on a {SAMPLE_PITCH_M} m grid.
    </p>
    <div className="character-split">
      <div className="character-half" data-side="residential">
        <span className="character-swatch" style={{ background: CLASS_COLOR.residential }} />
        <strong>{percent(reading.residentialShare)}</strong>
        <span>Residential</span>
      </div>
      <div className="character-half" data-side="commercial">
        <span className="character-swatch" style={{ background: CLASS_COLOR.commercial }} />
        <strong>{percent(reading.commercialShare)}</strong>
        <span>Commercial &amp; retail</span>
      </div>
    </div>
    {/*
      A single bar of the whole disc, unmapped land included as its own band.
      Dropping it would rebase every share onto mapped land and make three
      tagged blocks look like a whole neighbourhood.
    */}
    <div className="character-bar" role="img"
      aria-label={`${reading.shares.map(item => `${CLASS_LABEL[item.klass]} ${percent(item.share)}`).join(', ')}${reading.shares.length ? ', ' : ''}unmapped ${percent(reading.unmappedShare)}`}>
      {reading.shares.map(item => <span key={item.klass}
        style={{ width: `${item.share * 100}%`, background: CLASS_COLOR[item.klass] }} />)}
      <span className="character-unmapped" style={{ width: `${reading.unmappedShare * 100}%` }} />
    </div>
    <ul className="character-legend">
      {reading.shares.map(item => <li key={item.klass}>
        <span style={{ background: CLASS_COLOR[item.klass] }} />{CLASS_LABEL[item.klass]}<strong>{percent(item.share)}</strong>
      </li>)}
      <li><span className="character-unmapped" />Unmapped<strong>{percent(reading.unmappedShare)}</strong></li>
    </ul>
    {fit && <p className="character-fit" data-fit={reading.character}>{fit}</p>}
    <p className="neighbourhood-note">
      Volunteer-contributed OpenStreetMap land use, never a zoning determination: the zone that governs
      this plot is in the constraint checklist. Unmapped land is land nobody has tagged, not vacant land.
    </p>
  </section>;
}
