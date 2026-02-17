"use client";

import { useEffect, useState } from "react";

type SofHolding = { symbol: string; weight: number; reason?: string };

type SofRisk = {
  asOfWeekEnding: string;
  ema13: number;
  ema34: number;
  riskOn: boolean;
  defensiveSymbol: string;
};

type SofLiveResponse =
  | { timestamp: string; holdings: SofHolding[]; risk: SofRisk }
  | { error: string };

async function fetchSofLive(): Promise<SofLiveResponse> {
  const res = await fetch("/api/sof/live", { cache: "no-store" });
  return (await res.json()) as SofLiveResponse;
}

function fmtPct(x: number): string {
  return `${(x * 100).toFixed(2)}%`;
}

function fmtNum(x: number): string {
  return Number.isFinite(x) ? x.toFixed(4) : String(x);
}

function LoadingBox() {
  return (
    <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900/40 dark:text-zinc-300">
      Loading…
    </div>
  );
}

function ErrorBox({ message }: { message: string }) {
  return (
    <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-900 dark:border-red-900/40 dark:bg-red-950/40 dark:text-red-200">
      {message}
    </div>
  );
}

function RiskPill({ riskOn }: { riskOn: boolean }) {
  return (
    <span
      className={
        "inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium " +
        (riskOn
          ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200"
          : "bg-amber-100 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200")
      }
    >
      {riskOn ? "Risk-on" : "Risk-off"}
    </span>
  );
}

export function SofLiveClient() {
  const [data, setData] = useState<SofLiveResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const d = await fetchSofLive();
        if (!cancelled) setData(d);
      } catch (e) {
        if (!cancelled) {
          setData({ error: e instanceof Error ? e.message : "Failed to load" });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) return <LoadingBox />;
  if (!data) return <ErrorBox message="No data" />;
  if ("error" in data) return <ErrorBox message={data.error} />;

  return (
    <div className="flex flex-col gap-4 text-sm">
      <div className="flex flex-col gap-2 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex items-center justify-between gap-3">
          <div className="font-medium">Signal</div>
          <RiskPill riskOn={data.risk.riskOn} />
        </div>
        <div className="grid grid-cols-1 gap-2 text-xs text-zinc-700 dark:text-zinc-300 sm:grid-cols-2">
          <div>
            <span className="text-zinc-500 dark:text-zinc-400">Week ending</span>: {data.risk.asOfWeekEnding}
          </div>
          <div>
            <span className="text-zinc-500 dark:text-zinc-400">Defensive</span>: {data.risk.defensiveSymbol}
          </div>
          <div>
            <span className="text-zinc-500 dark:text-zinc-400">EMA13</span>: {fmtNum(data.risk.ema13)}
          </div>
          <div>
            <span className="text-zinc-500 dark:text-zinc-400">EMA34</span>: {fmtNum(data.risk.ema34)}
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
        <table className="w-full border-collapse text-left text-sm">
          <thead className="bg-zinc-100 text-xs text-zinc-600 dark:bg-zinc-900 dark:text-zinc-300">
            <tr>
              <th className="px-3 py-2 font-medium">Symbol</th>
              <th className="px-3 py-2 font-medium">Target weight</th>
              <th className="px-3 py-2 font-medium">Reason</th>
            </tr>
          </thead>
          <tbody className="bg-white dark:bg-zinc-950">
            {data.holdings.map((h) => (
              <tr key={h.symbol} className="border-t border-zinc-200 dark:border-zinc-800">
                <td className="px-3 py-2 font-mono text-xs">{h.symbol}</td>
                <td className="px-3 py-2">{fmtPct(h.weight)}</td>
                <td className="px-3 py-2 text-zinc-600 dark:text-zinc-400">{h.reason ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="text-xs text-zinc-500 dark:text-zinc-400">Updated: {new Date(data.timestamp).toLocaleString()}</div>
    </div>
  );
}
