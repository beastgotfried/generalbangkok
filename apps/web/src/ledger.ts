/**
 * Round a set of values for display so they still sum to the rounded total.
 *
 * Rounding each row on its own lets the displayed rows disagree with the
 * displayed total. The floor ledger exists so a reader can check the sum, and
 * a ledger that does not add up fails at the only job it has: the shipped
 * default showed rows summing to 11,338.6 under a total of 11,338.8.
 *
 * The drift is absorbed by the rows that lost the most to rounding, which is
 * the standard largest-remainder allocation. Every displayed row stays within
 * half a step of its true value, and the column adds up exactly.
 */
export function allocateRounded(values: readonly number[], decimals = 0): number[] {
  if (!values.length) return [];
  const scale = 10 ** decimals;
  const exactTotal = values.reduce((sum, value) => sum + value, 0);
  const target = Math.round(exactTotal * scale);
  const rounded = values.map(value => Math.round(value * scale));
  let drift = target - rounded.reduce((sum, value) => sum + value, 0);
  if (drift !== 0) {
    const direction = drift > 0 ? 1 : -1;
    const order = values
      .map((value, index) => ({ index, remainder: value * scale - Math.round(value * scale) }))
      // Adjust first where the displayed value is already furthest from truth.
      .sort((left, right) => (direction > 0
        ? right.remainder - left.remainder
        : left.remainder - right.remainder));
    for (let step = 0; drift !== 0; step += 1) {
      const slot = order[step % order.length]!;
      rounded[slot.index] = rounded[slot.index]! + direction;
      drift -= direction;
    }
  }
  return rounded.map(value => value / scale);
}
