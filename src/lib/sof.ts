import { optionalEnv } from "@/lib/env";
import { ema, toFridayWeeklySeries } from "@/lib/indicators";
import { getTopHoldingsFromSpy } from "@/lib/spyHoldings";
import { getStooqDailyCloses } from "@/lib/stooq";

const UPRO_SYMBOL = "UPRO";
const QQQ_SYMBOL = "QQQ";

export type SofHolding = {
  symbol: string;
  weight: number;
  reason?: string;
};

export type SofRiskSignal = {
  asOfWeekEnding: string;
  ema13: number;
  ema34: number;
  riskOn: boolean;
  defensiveSymbol: string;
};

export type SofLiveResult = {
  timestamp: string;
  holdings: SofHolding[];
  risk: SofRiskSignal;
};

function getManualSymbols(): string[] {
  const raw = process.env.SOF_MANUAL_SYMBOLS;
  if (!raw) return [];

  const symbols = raw
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter((s) => s.length > 0);

  return [...new Set(symbols)];
}

function isDuplicateGroupSymbol(symbol: string): boolean {
  return symbol === "GOOG" || symbol === "GOOGL";
}

function groupKey(symbol: string): string {
  if (isDuplicateGroupSymbol(symbol)) return "GOOG";
  return symbol;
}

export async function computeQqqWeeklyEmaRiskSignal(): Promise<SofRiskSignal> {
  const defensiveSymbol = optionalEnv("SOF_DEFENSIVE_SYMBOL", "BIL");

  let daily: Array<{ date: string; close: number }> = [];
  if (process.env.FMP_API_KEY) {
    try {
      const { getHistoricalEodFull } = await import("@/lib/fmp");
      const hist = await getHistoricalEodFull(QQQ_SYMBOL);
      daily = hist.historical.map((h) => ({ date: h.date, close: h.close }));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes("402") || msg.includes("403")) {
        const stooq = await getStooqDailyCloses("qqq.us");
        daily = stooq.map((b) => ({ date: b.date, close: b.close }));
      } else {
        throw e;
      }
    }
  } else {
    const stooq = await getStooqDailyCloses("qqq.us");
    daily = stooq.map((b) => ({ date: b.date, close: b.close }));
  }

  const weekly = toFridayWeeklySeries(daily);
  if (weekly.length < 40) {
    throw new Error("Not enough weekly data to compute EMA13/EMA34");
  }

  const closes = weekly.map((w) => w.close);
  const ema13 = ema(closes, 13);
  const ema34 = ema(closes, 34);

  const lastIdx = closes.length - 1;
  const last13 = ema13[lastIdx];
  const last34 = ema34[lastIdx];

  return {
    asOfWeekEnding: weekly[lastIdx].weekEnding,
    ema13: last13,
    ema34: last34,
    riskOn: last13 >= last34,
    defensiveSymbol,
  };
}

export async function computeSofLive(): Promise<SofLiveResult> {
  const risk = await computeQqqWeeklyEmaRiskSignal();

  const manual = getManualSymbols();
  let symbols: string[];
  if (manual.length > 0) {
    symbols = manual;
  } else {
    const top = await getTopHoldingsFromSpy(25);

    const picked: string[] = [];
    const groupBest = new Map<string, { symbol: string; weight: number }>();

    for (const h of top) {
      const gk = groupKey(h.symbol);
      const existing = groupBest.get(gk);
      if (!existing || h.weight > existing.weight) {
        groupBest.set(gk, { symbol: h.symbol, weight: h.weight });
      }
    }

    for (const v of [...groupBest.values()].sort((a, b) => b.weight - a.weight)) {
      picked.push(v.symbol);
      if (picked.length >= 15) break;
    }

    symbols = picked;
  }

  if (!symbols.includes(UPRO_SYMBOL)) {
    symbols.push(UPRO_SYMBOL);
  }

  const equalWeight = 1 / symbols.length;

  const holdings: SofHolding[] = symbols
    .sort((a, b) => a.localeCompare(b))
    .map((symbol) => ({
      symbol,
      weight: equalWeight,
    }));

  if (!risk.riskOn) {
    return {
      timestamp: new Date().toISOString(),
      holdings: [{ symbol: risk.defensiveSymbol, weight: 1, reason: "Risk-off: QQQ weekly EMA13 < EMA34" }],
      risk,
    };
  }

  return {
    timestamp: new Date().toISOString(),
    holdings,
    risk,
  };
}
