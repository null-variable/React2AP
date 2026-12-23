/** Halves go away from zero, as in the engine. Never "-0.0". */
export function fixed(value: number, decimals: number): string {
  const unit = 10 ** decimals;
  const rounded = (Math.sign(value) * Math.round(Math.abs(value) * unit)) / unit;
  return (rounded === 0 ? 0 : rounded).toFixed(decimals);
}
