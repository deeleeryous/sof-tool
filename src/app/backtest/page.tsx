"use client";

import { useMemo, useState } from "react";

type BacktestPoint = { date: string; value: number; riskOn: boolean };

type BacktestUniverse = { evaluationDate: string; executionDate: string; symbols: string[] };

type BacktestEvent =
  | { type: "rebalance"; evaluationDate: string; executionDate: string; symbols: string[] }
  | { type: "risk_switch"; signalDate: string; executionDate: string; riskOnAfter: boolean };

type BacktestResult = {
  start: string;
  end: string;
  initialCapital: number;
  finalValue: number;
  cagr: number;
  maxDrawdown: number;
  points: BacktestPoint[];
  symbols: string[];
  universes: BacktestUniverse[];
  events: BacktestEvent[];
  defensiveSymbol: string;
  benchmark: {
    symbol: string;
    points: Array<{ date: string; value: number }>;
    finalValue: number;
    cagr: number;
    maxDrawdown: number;
  };
};

type ApiResponse = BacktestResult | { error: string };

function fmtPct(x: number): string {
  return `${(x * 100).toFixed(2)}%`;
}

function fmtMoney(x: number): string {
  return x.toLocaleString(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 0 });
}

function equityPath(points: Array<{ value: number }>, width: number, height: number, pad: number): string {
  if (points.length === 0) return "";
  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = Math.max(1e-9, max - min);

  const xStep = (width - 2 * pad) / Math.max(1, points.length - 1);

  return points
    .map((p, i) => {
      const x = pad + i * xStep;
      const y = pad + (height - 2 * pad) * (1 - (p.value - min) / range);
      return `${i === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(" ");
}

function buildChartScales(points: BacktestPoint[], width: number, height: number, pad: number) {
  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = Math.max(1e-9, max - min);
  const xStep = (width - 2 * pad) / Math.max(1, points.length - 1);

  function xAtIndex(i: number): number {
    return pad + i * xStep;
  }

  function yAtValue(v: number): number {
    return pad + (height - 2 * pad) * (1 - (v - min) / range);
  }

  const indexByDate = new Map<string, number>();
  for (let i = 0; i < points.length; i++) {
    indexByDate.set(points[i].date, i);
  }

  return { xAtIndex, yAtValue, indexByDate, min, max };
}

export default function BacktestPage() {
  const today = new Date();
  const defaultEnd = today.toISOString().slice(0, 10);
  const defaultStart = new Date(Date.UTC(today.getUTCFullYear() - 5, today.getUTCMonth(), today.getUTCDate()))
    .toISOString()
    .slice(0, 10);

  const [start, setStart] = useState(defaultStart);
  const [end, setEnd] = useState(defaultEnd);
  const [initialCapital, setInitialCapital] = useState("10000");
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<ApiResponse | null>(null);

  const chart = useMemo(() => {
    if (!data || "error" in data) return null;
    const width = 900;
    const height = 260;
    const pad = 12;
    const path = equityPath(data.points, width, height, pad);
    const benchmarkPath = equityPath(data.benchmark.points, width, height, pad);

    const combined = data.points.map((p, i) => ({
      date: p.date,
      value: p.value,
      bench: data.benchmark.points[i]?.value,
    }));
    const allValues = combined
      .flatMap((p) => [p.value, p.bench])
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    const min = Math.min(...allValues);
    const max = Math.max(...allValues);
    const range = Math.max(1e-9, max - min);
    const xStep = (width - 2 * pad) / Math.max(1, combined.length - 1);

    const indexByDate = new Map<string, number>();
    for (let i = 0; i < data.points.length; i++) indexByDate.set(data.points[i].date, i);

    function xAtIndex(i: number): number {
      return pad + i * xStep;
    }

    function yAtValue(v: number): number {
      return pad + (height - 2 * pad) * (1 - (v - min) / range);
    }

    const markers = data.events
      .map((ev) => {
        const exec = ev.executionDate;
        const idx = indexByDate.get(exec);
        if (idx === undefined) return null;

        const pt = data.points[idx];
        const x = xAtIndex(idx);
        const y = yAtValue(pt.value);

        return {
          type: ev.type,
          x,
          y,
          riskOnAfter: ev.type === "risk_switch" ? ev.riskOnAfter : undefined,
        };
      })
      .filter((m): m is NonNullable<typeof m> => m !== null);

    return { path, benchmarkPath, width, height, pad, markers, yAtValue, xAtIndex };
  }, [data]);

  async function run() {
    setLoading(true);
    setData(null);
    try {
      const url = new URL("/api/sof/backtest", window.location.origin);
      url.searchParams.set("start", start);
      url.searchParams.set("end", end);
      url.searchParams.set("initialCapital", initialCapital);

      const res = await fetch(url.toString(), { cache: "no-store" });
      const json = (await res.json()) as ApiResponse;
      setData(json);
    } catch (e) {
      setData({ error: e instanceof Error ? e.message : "Failed to run backtest" });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-zinc-50 font-sans text-zinc-950 dark:bg-black dark:text-zinc-50">
      <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-10">
        <header className="flex flex-col gap-2">
          <h1 className="text-3xl font-semibold tracking-tight">SOF Backtest</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Quarterly rebalances, equal weights, QQQ weekly EMA 13/34 risk filter.
          </p>
        </header>

        <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-zinc-600 dark:text-zinc-400">Start</span>
              <input
                className="h-10 rounded-lg border border-zinc-200 bg-white px-3 dark:border-zinc-800 dark:bg-black"
                type="date"
                value={start}
                onChange={(e) => setStart(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-zinc-600 dark:text-zinc-400">End</span>
              <input
                className="h-10 rounded-lg border border-zinc-200 bg-white px-3 dark:border-zinc-800 dark:bg-black"
                type="date"
                value={end}
                onChange={(e) => setEnd(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-zinc-600 dark:text-zinc-400">Initial capital</span>
              <input
                className="h-10 rounded-lg border border-zinc-200 bg-white px-3 dark:border-zinc-800 dark:bg-black"
                inputMode="decimal"
                value={initialCapital}
                onChange={(e) => setInitialCapital(e.target.value)}
              />
            </label>
            <div className="flex items-end">
              <button
                className="h-10 w-full rounded-lg bg-zinc-950 px-4 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-50 dark:text-black dark:hover:bg-zinc-200"
                disabled={loading}
                onClick={run}
              >
                {loading ? "Running…" : "Run backtest"}
              </button>
            </div>
          </div>
        </section>

        {data && "error" in data && (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-red-900 dark:border-red-900/40 dark:bg-red-950/40 dark:text-red-200">
            {data.error}
          </div>
        )}

        {data && !("error" in data) && (
          <>
            <section className="rounded-2xl border border-zinc-200 bg-white p-5 text-sm dark:border-zinc-800 dark:bg-zinc-950">
              <div className="text-sm font-medium">Assumptions</div>
              <div className="mt-2 grid grid-cols-1 gap-2 text-xs text-zinc-600 dark:text-zinc-400 sm:grid-cols-2">
                <div>
                  <span className="text-zinc-500 dark:text-zinc-400">Universe selection</span>: Top 15 SPY holdings by weight
                  (Polygon holdings snapshot), + UPRO
                </div>
                <div>
                  <span className="text-zinc-500 dark:text-zinc-400">Execution timing</span>: Signal/rebalance evaluated at close of
                  day t, executed at close of next trading day (t+1)
                </div>
                <div>
                  <span className="text-zinc-500 dark:text-zinc-400">Risk-off</span>: 100% {data.defensiveSymbol}
                </div>
                <div>
                  <span className="text-zinc-500 dark:text-zinc-400">Prices</span>: Stooq daily closes
                </div>
              </div>
            </section>

            <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
                <div className="text-xs text-zinc-500 dark:text-zinc-400">Final value</div>
                <div className="mt-1 text-2xl font-semibold">{fmtMoney(data.finalValue)}</div>
                <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  {data.benchmark.symbol} final: {fmtMoney(data.benchmark.finalValue)}
                </div>
              </div>
              <div className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
                <div className="text-xs text-zinc-500 dark:text-zinc-400">CAGR</div>
                <div className="mt-1 text-2xl font-semibold">{fmtPct(data.cagr)}</div>
                <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  {data.benchmark.symbol} CAGR: {fmtPct(data.benchmark.cagr)}
                </div>
              </div>
              <div className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
                <div className="text-xs text-zinc-500 dark:text-zinc-400">Max drawdown</div>
                <div className="mt-1 text-2xl font-semibold">{fmtPct(data.maxDrawdown)}</div>
                <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  {data.benchmark.symbol} max DD: {fmtPct(data.benchmark.maxDrawdown)}
                </div>
              </div>
            </section>

            <section className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-medium">Equity curve</div>
                  <div className="text-xs text-zinc-500 dark:text-zinc-400">
                    {data.start} → {data.end}
                  </div>
                </div>
                <a
                  className="text-sm font-medium text-blue-600 underline-offset-4 hover:underline dark:text-blue-400"
                  href={`/api/sof/backtest?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}&initialCapital=${encodeURIComponent(initialCapital)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  View raw JSON
                </a>
              </div>

              <div className="mt-3 flex flex-wrap gap-3 text-xs text-zinc-600 dark:text-zinc-400">
                <div className="inline-flex items-center gap-2">
                  <span className="inline-block h-0.5 w-6 bg-zinc-500 dark:bg-zinc-300" />
                  SOF
                </div>
                <div className="inline-flex items-center gap-2">
                  <span className="inline-block h-0.5 w-6 bg-violet-500" />
                  {data.benchmark.symbol} buy & hold
                </div>
                <div className="inline-flex items-center gap-2">
                  <span className="inline-block h-3 w-3 rounded-sm bg-blue-500" />
                  Rebalance exec
                </div>
                <div className="inline-flex items-center gap-2">
                  <span className="inline-block h-3 w-3 rounded-full bg-emerald-500" />
                  Risk switch to risk-on
                </div>
                <div className="inline-flex items-center gap-2">
                  <span className="inline-block h-3 w-3 rounded-full bg-rose-500" />
                  Risk switch to risk-off
                </div>
              </div>

              <div className="mt-4 overflow-x-auto">
                <svg width={900} height={260} viewBox="0 0 900 260" className="min-w-[900px]">
                  <rect x="0" y="0" width="900" height="260" fill="transparent" />
                  {chart?.benchmarkPath ? (
                    <path d={chart.benchmarkPath} fill="none" stroke="rgb(139 92 246)" strokeWidth="2" opacity={0.9} />
                  ) : null}
                  {chart?.path ? <path d={chart.path} fill="none" stroke="currentColor" strokeWidth="2" /> : null}

                  {chart?.markers
                    ? chart.markers.map((m, i) => {
                        if (m.type === "rebalance") {
                          return (
                            <line
                              key={`rb-${i}`}
                              x1={m.x}
                              x2={m.x}
                              y1={chart.pad}
                              y2={chart.height - chart.pad}
                              stroke="rgb(59 130 246)"
                              strokeWidth={1}
                              opacity={0.35}
                            />
                          );
                        }

                        const fill = m.riskOnAfter ? "rgb(16 185 129)" : "rgb(244 63 94)";
                        return <circle key={`rs-${i}`} cx={m.x} cy={m.y} r={3} fill={fill} opacity={0.9} />;
                      })
                    : null}
                </svg>
              </div>
            </section>

            <section className="rounded-2xl border border-zinc-200 bg-white p-5 text-sm dark:border-zinc-800 dark:bg-zinc-950">
              <div className="text-sm font-medium">Universe</div>
              <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Top 15 holdings in SPY by weight at time of backtest run, plus UPRO. Risk-off allocates to {data.defensiveSymbol}.
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {data.symbols
                  .slice()
                  .sort((a, b) => a.localeCompare(b))
                  .map((s) => (
                    <span
                      key={s}
                      className="rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1 text-xs dark:border-zinc-800 dark:bg-zinc-900/40"
                    >
                      {s}
                    </span>
                  ))}
              </div>
            </section>

            <section className="rounded-2xl border border-zinc-200 bg-white p-5 text-sm dark:border-zinc-800 dark:bg-zinc-950">
              <div className="text-sm font-medium">Quarterly universes</div>
              <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Evaluation date = when the holdings snapshot was requested. Execution date = when the rebalance was applied.
              </div>

              <div className="mt-3 flex flex-col gap-3">
                {data.universes.length === 0 ? (
                  <div className="text-xs text-zinc-600 dark:text-zinc-400">No quarterly snapshots recorded.</div>
                ) : (
                  data.universes.map((u) => (
                    <div
                      key={`${u.evaluationDate}-${u.executionDate}`}
                      className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900/40"
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div className="text-sm font-medium">
                          {u.evaluationDate} → {u.executionDate}
                        </div>
                        <div className="text-xs text-zinc-500 dark:text-zinc-400">{u.symbols.length} symbols</div>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {u.symbols
                          .slice()
                          .sort((a, b) => a.localeCompare(b))
                          .map((s) => (
                            <span
                              key={s}
                              className="rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs dark:border-zinc-800 dark:bg-black"
                            >
                              {s}
                            </span>
                          ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="rounded-2xl border border-zinc-200 bg-white p-5 text-sm dark:border-zinc-800 dark:bg-zinc-950">
              <div className="text-sm font-medium">Event log</div>
              <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Risk switches and quarterly rebalances (executed on the next trading day).
              </div>

              <div className="mt-3 overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
                <table className="w-full border-collapse text-left text-sm">
                  <thead className="bg-zinc-100 text-xs text-zinc-600 dark:bg-zinc-900 dark:text-zinc-300">
                    <tr>
                      <th className="px-3 py-2 font-medium">Type</th>
                      <th className="px-3 py-2 font-medium">Signal/Eval</th>
                      <th className="px-3 py-2 font-medium">Exec</th>
                      <th className="px-3 py-2 font-medium">Details</th>
                    </tr>
                  </thead>
                  <tbody className="bg-white dark:bg-zinc-950">
                    {data.events.map((ev, idx) => (
                      <tr key={idx} className="border-t border-zinc-200 dark:border-zinc-800">
                        <td className="px-3 py-2 text-xs font-medium">
                          {ev.type === "rebalance" ? "Rebalance" : "Risk switch"}
                        </td>
                        <td className="px-3 py-2 font-mono text-xs">
                          {ev.type === "rebalance" ? ev.evaluationDate : ev.signalDate}
                        </td>
                        <td className="px-3 py-2 font-mono text-xs">{ev.executionDate}</td>
                        <td className="px-3 py-2 text-xs text-zinc-600 dark:text-zinc-400">
                          {ev.type === "rebalance"
                            ? `${ev.symbols.length} symbols`
                            : `to ${ev.riskOnAfter ? "risk-on" : "risk-off"}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
