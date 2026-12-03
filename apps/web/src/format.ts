export const number = (value: number, decimals = 0) => new Intl.NumberFormat('en', { maximumFractionDigits: decimals }).format(value);
export const quantity = (value: number | null, unit: string) => value === null ? 'Unconfirmed' : `${number(value, unit === 'ratio' ? 2 : 1)}${unit === 'ratio' ? '×' : unit === 'none' || unit === 'count' ? '' : ` ${unit}`}`;

/**
 * The smallest limit that still prints as a non-zero number at one decimal.
 *
 * The engine's buildable-area floor is 1e-6 m²: a positive threshold that a
 * reader sees as "0 m²". Printed literally, a failing row read
 * "0 m² ≥ 0 m²", which looks like the model contradicting itself rather than
 * a site with no buildable land. Below display precision the threshold is
 * stated as "> 0 m²", and the comparison drops the redundant relation.
 */
export const MIN_DISPLAYED_LIMIT = 0.05;

export function limitQuantity(limit: number | null, unit: string): string {
  if (limit === null) return 'Unconfirmed';
  if (limit > 0 && limit < MIN_DISPLAYED_LIMIT) {
    return unit === 'ratio' || unit === 'none' || unit === 'count' ? '> 0' : `> 0 ${unit}`;
  }
  return quantity(limit, unit);
}

/** A measured value against its limit, with display-safe limits and no "≥ > 0". */
export function comparisonQuantity(
  measured: number | null,
  limit: number | null,
  unit: string,
  relation: 'at-most' | 'at-least' | 'informational',
): string {
  const limitText = limitQuantity(limit, unit);
  if (relation === 'informational' || limit === null) return quantity(measured, unit);
  // "0 m² ≥ > 0 m²" reads as two operators; the limit already carries one.
  if (limitText.startsWith('>')) return `${quantity(measured, unit)} ${limitText}`;
  return `${quantity(measured, unit)} ${relation === 'at-least' ? '≥' : '≤'} ${limitText}`;
}

/** "1 floor", "7 floors". A count beside a plural noun reads as unfinished. */
export function plural(count: number, one: string, many = `${one}s`): string {
  return count === 1 ? one : many;
}

/** Reader-facing names for internal engine/scenario provenance tags. */
export const PROVENANCE_LABEL: Record<string, string> = {
  'engine:geometry': 'Geometry computed by this model',
  'engine:epsg-32647': 'Projected to EPSG:32647 local metres',
  'engine:road-frontage': 'Road frontage computed by this model',
  'engine:far-osr-budget': 'Floor-area and open-space budget computed by this model',
  'engine:rule-profile': 'The selected reference rule profile',
  'scenario:plot': 'The study boundary you supplied',
  'scenario:zone': 'The zone evidence you supplied',
  'scenario:road': 'The facing road you supplied',
  'scenario:program': 'The building program you supplied',
};
