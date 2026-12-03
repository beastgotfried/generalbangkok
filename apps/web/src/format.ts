export const number = (value: number, decimals = 0) => new Intl.NumberFormat('en', { maximumFractionDigits: decimals }).format(value);
export const quantity = (value: number | null, unit: string) => value === null ? 'Unconfirmed' : `${number(value, unit === 'ratio' ? 2 : 1)}${unit === 'ratio' ? '×' : unit === 'none' || unit === 'count' ? '' : ` ${unit}`}`;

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
