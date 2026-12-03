export const number = (value: number, decimals = 0) => new Intl.NumberFormat('en', { maximumFractionDigits: decimals }).format(value);
export const quantity = (value: number | null, unit: string) => value === null ? 'Unconfirmed' : `${number(value, unit === 'ratio' ? 2 : 1)}${unit === 'ratio' ? '×' : unit === 'none' || unit === 'count' ? '' : ` ${unit}`}`;
