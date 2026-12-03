export const number = (value: number, decimals = 0) => new Intl.NumberFormat('en', { maximumFractionDigits: decimals }).format(value);
export const quantity = (value: number | null, unit: string) => value === null ? 'Unconfirmed' : `${number(value, unit === 'ratio' ? 2 : 1)}${unit === 'ratio' ? '×' : unit === 'none' || unit === 'count' ? '' : ` ${unit}`}`;

/** "1 floor", "7 floors". A count beside a plural noun reads as unfinished. */
export function plural(count: number, one: string, many = `${one}s`): string {
  return count === 1 ? one : many;
}
