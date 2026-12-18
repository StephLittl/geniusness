// Round axis ticks covering [min, max]. Time scores (seconds) step in clock
// units so ticks read 1:00, 1:30, 2:00 rather than 1:07, 1:34.
export function niceTicks(min, max, { count = 4, time = false, zero = false } = {}) {
  if (zero) min = Math.min(0, min)
  if (min === max) {
    const pad = Math.abs(min) * 0.1 || 1
    min -= pad
    max += pad
  }
  const raw = (max - min) / count
  const steps = time
    ? [1, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200]
    : niceDecimalSteps(raw)
  const step = steps.find((s) => s >= raw) || steps[steps.length - 1]
  const lo = Math.floor(min / step) * step
  const hi = Math.ceil(max / step) * step
  const ticks = []
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(+v.toFixed(6))
  return { ticks, lo, hi }
}

function niceDecimalSteps(raw) {
  const pow = 10 ** Math.floor(Math.log10(raw || 1))
  return [1, 2, 2.5, 5, 10].map((m) => m * pow)
}
