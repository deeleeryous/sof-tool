export function ema(values: number[], period: number): number[] {
  if (period <= 0) throw new Error("EMA period must be > 0");
  if (values.length === 0) return [];

  const k = 2 / (period + 1);
  const out: number[] = new Array(values.length);

  out[0] = values[0];
  for (let i = 1; i < values.length; i++) {
    out[i] = values[i] * k + out[i - 1] * (1 - k);
  }

  return out;
}

export function toFridayWeeklySeries(daily: Array<{ date: string; close: number }>): Array<{ weekEnding: string; close: number }> {
  const sorted = [...daily].sort((a, b) => a.date.localeCompare(b.date));

  const byWeek = new Map<string, { date: string; close: number }>();
  for (const p of sorted) {
    const d = new Date(p.date + "T00:00:00Z");
    const day = d.getUTCDay();
    const diffToFriday = (5 - day + 7) % 7;
    const friday = new Date(d);
    friday.setUTCDate(d.getUTCDate() + diffToFriday);
    const weekKey = friday.toISOString().slice(0, 10);

    const existing = byWeek.get(weekKey);
    if (!existing || existing.date < p.date) {
      byWeek.set(weekKey, { date: p.date, close: p.close });
    }
  }

  return [...byWeek.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([weekEnding, v]) => ({ weekEnding, close: v.close }));
}
