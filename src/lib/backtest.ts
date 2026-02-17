import { optionalEnv } from "@/lib/env";
import { ema, toFridayWeeklySeries } from "@/lib/indicators";
import { getEtfHoldings } from "@/lib/polygon";
import { getStooqDailyCloses } from "@/lib/stooq";

const UPRO_SYMBOL = "UPRO";
const QQQ_SYMBOL = "QQQ";

type DailyClose = { date: string; close: number };

type BacktestPoint = {
  date: string;
  value: number;
  riskOn: boolean;
};

export type BacktestResult = {
  start: string;
  end: string;
  initialCapital: number;
  finalValue: number;
  cagr: number;
  maxDrawdown: number;
  points: BacktestPoint[];
  symbols: string[];
  universes: Array<{
    evaluationDate: string;
    executionDate: string;
    symbols: string[];
  }>;
  events: Array<
    | {
        type: "rebalance";
        evaluationDate: string;
        executionDate: string;
        symbols: string[];
      }
    | {
        type: "risk_switch";
        signalDate: string;
        executionDate: string;
        riskOnAfter: boolean;
      }
  >;
  defensiveSymbol: string;
  benchmark: {
    symbol: string;
    points: Array<{ date: string; value: number }>;
    finalValue: number;
    cagr: number;
    maxDrawdown: number;
  };
};

function isDuplicateGroupSymbol(symbol: string): boolean {
  return symbol === "GOOG" || symbol === "GOOGL";
}

function groupKey(symbol: string): string {
  if (isDuplicateGroupSymbol(symbol)) return "GOOG";
  return symbol;
}

function toStooqSymbol(symbol: string): string {
  return `${symbol.toLowerCase()}.us`;
}

function clampIsoDate(d: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) {
    throw new Error("Dates must be YYYY-MM-DD");
  }
  return d;
}

function quarterStartMonths(): number[] {
  return [1, 4, 7, 10];
}

function isQuarterStart(date: Date): boolean {
  const m = date.getUTCMonth() + 1;
  return quarterStartMonths().includes(m) && date.getUTCDate() === 1;
}

function addDaysUTC(date: Date, days: number): Date {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

function computeCagr(startValue: number, endValue: number, startDate: string, endDate: string): number {
  const start = new Date(startDate + "T00:00:00Z").getTime();
  const end = new Date(endDate + "T00:00:00Z").getTime();
  const years = (end - start) / (365.25 * 24 * 3600 * 1000);
  if (years <= 0) return 0;
  if (startValue <= 0) return 0;
  return Math.pow(endValue / startValue, 1 / years) - 1;
}

function computeMaxDrawdown(values: number[]): number {
  let peak = -Infinity;
  let maxDd = 0;
  for (const v of values) {
    if (v > peak) peak = v;
    if (peak > 0) {
      const dd = (peak - v) / peak;
      if (dd > maxDd) maxDd = dd;
    }
  }
  return maxDd;
}

function buildQuarterlyRebalanceDates(tradingDates: string[]): Set<string> {
  const set = new Set<string>();
  if (tradingDates.length === 0) return set;

  let lastQuarterKey = "";
  for (const d of tradingDates) {
    const dt = new Date(d + "T00:00:00Z");
    const q = Math.floor(dt.getUTCMonth() / 3) + 1;
    const quarterKey = `${dt.getUTCFullYear()}-Q${q}`;
    if (quarterKey !== lastQuarterKey) {
      set.add(d);
      lastQuarterKey = quarterKey;
    }
  }

  return set;
}

async function getUniverseSymbolsForRebalanceDate(rebalanceDate: string): Promise<string[]> {
  const manualRaw = process.env.SOF_MANUAL_SYMBOLS;
  if (manualRaw) {
    const symbols = manualRaw
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter((s) => s.length > 0);
    const unique = [...new Set(symbols)];
    if (!unique.includes(UPRO_SYMBOL)) unique.push(UPRO_SYMBOL);
    return unique;
  }

  let date = rebalanceDate;
  let holdings = await getEtfHoldings({ ticker: "SPY", date });

  for (let i = 0; i < 10 && holdings.length === 0; i++) {
    const d = new Date(date + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() - 1);
    date = d.toISOString().slice(0, 10);
    holdings = await getEtfHoldings({ ticker: "SPY", date });
  }

  if (holdings.length === 0) {
    throw new Error(`No SPY holdings returned by Polygon for ${rebalanceDate}`);
  }

  const top = holdings
    .filter((h) => typeof h.ticker === "string" && h.ticker.length > 0)
    .map((h) => ({ symbol: (h.ticker ?? "").toUpperCase(), weight: typeof h.weight === "number" ? h.weight : 0 }))
    .filter((h) => Number.isFinite(h.weight) && h.weight > 0)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 50);

  const groupBest = new Map<string, { symbol: string; weight: number }>();
  for (const h of top) {
    const gk = groupKey(h.symbol);
    const existing = groupBest.get(gk);
    if (!existing || h.weight > existing.weight) {
      groupBest.set(gk, { symbol: h.symbol, weight: h.weight });
    }
  }

  const picked: string[] = [];
  for (const v of [...groupBest.values()].sort((a, b) => b.weight - a.weight)) {
    picked.push(v.symbol);
    if (picked.length >= 15) break;
  }

  if (!picked.includes(UPRO_SYMBOL)) picked.push(UPRO_SYMBOL);
  return picked;
}

async function getPriceIndexCached(
  cache: Map<string, Map<string, number>>,
  symbol: string,
  start: string,
  end: string,
): Promise<Map<string, number>> {
  const existing = cache.get(symbol);
  if (existing) return existing;

  const stooq = await getStooqDailyCloses(toStooqSymbol(symbol));
  const filtered = stooq.filter((b) => b.date >= start && b.date <= end);
  if (filtered.length === 0) {
    throw new Error(`No price history for ${symbol} between ${start} and ${end}`);
  }

  const idx = new Map<string, number>();
  for (const p of filtered) idx.set(p.date, p.close);
  cache.set(symbol, idx);
  return idx;
}

function buildDateIndex(series: Map<string, DailyClose[]>): string[] {
  const dateToCount = new Map<string, number>();
  const n = series.size;
  if (n === 0) return [];

  for (const s of series.values()) {
    const seen = new Set<string>();
    for (const p of s) {
      if (seen.has(p.date)) continue;
      seen.add(p.date);
      dateToCount.set(p.date, (dateToCount.get(p.date) ?? 0) + 1);
    }
  }

  return [...dateToCount.entries()]
    .filter(([, c]) => c === n)
    .map(([d]) => d)
    .sort((a, b) => a.localeCompare(b));
}

function indexPricesByDate(series: DailyClose[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const p of series) m.set(p.date, p.close);
  return m;
}

async function computeWeeklyRiskFlags(dates: string[], start: string, end: string): Promise<Map<string, boolean>> {
  const qqq = await getStooqDailyCloses(toStooqSymbol(QQQ_SYMBOL));
  const filtered = qqq.filter((b) => b.date >= start && b.date <= end);

  const weekly = toFridayWeeklySeries(filtered.map((b) => ({ date: b.date, close: b.close })));
  if (weekly.length < 40) {
    throw new Error("Not enough weekly data to compute EMA13/EMA34");
  }

  const closes = weekly.map((w) => w.close);
  const ema13 = ema(closes, 13);
  const ema34 = ema(closes, 34);

  const weeklyFlag = new Map<string, boolean>();
  for (let i = 0; i < weekly.length; i++) {
    weeklyFlag.set(weekly[i].weekEnding, ema13[i] >= ema34[i]);
  }

  const out = new Map<string, boolean>();
  let lastFlag = true;

  for (const d of dates) {
    const dt = new Date(d + "T00:00:00Z");
    const day = dt.getUTCDay();
    const diffToFriday = (5 - day + 7) % 7;
    const friday = new Date(dt);
    friday.setUTCDate(dt.getUTCDate() + diffToFriday);
    const weekKey = friday.toISOString().slice(0, 10);

    const flag = weeklyFlag.get(weekKey);
    if (flag !== undefined) lastFlag = flag;
    out.set(d, lastFlag);
  }

  return out;
}

export async function runBacktest(params: {
  start: string;
  end: string;
  initialCapital: number;
}): Promise<BacktestResult> {
  const start = clampIsoDate(params.start);
  const end = clampIsoDate(params.end);
  if (start > end) throw new Error("Start date must be <= end date");

  const defensiveSymbol = optionalEnv("SOF_DEFENSIVE_SYMBOL", "BIL");
  const priceCache = new Map<string, Map<string, number>>();

  const qqqIdx = await getPriceIndexCached(priceCache, QQQ_SYMBOL, start, end);
  const dates = [...qqqIdx.keys()].sort((a, b) => a.localeCompare(b));
  if (dates.length === 0) throw new Error("No trading dates in range");

  const spyIdx = await getPriceIndexCached(priceCache, "SPY", start, end);

  const rebalanceDates = buildQuarterlyRebalanceDates(dates);
  const riskByDate = await computeWeeklyRiskFlags(dates, dates[0], dates[dates.length - 1]);

  let cash = params.initialCapital;
  const shares = new Map<string, number>();
  let currentUniverse: string[] = [];
  let pendingUniverse: string[] | null = null;
  let pendingUniverseEffectiveIndex: number | null = null;
  let pendingRegime: boolean | null = null;
  let pendingRegimeEffectiveIndex: number | null = null;

  async function liquidate(date: string) {
    for (const [sym, qty] of shares.entries()) {
      const idx = await getPriceIndexCached(priceCache, sym, start, end);
      const px = idx.get(date);
      if (px === undefined) continue;
      cash += qty * px;
    }
    shares.clear();
  }

  async function buyToWeights(date: string, targetSymbols: string[]) {
    const weight = 1 / targetSymbols.length;
    const startingCash = cash;
    for (const sym of targetSymbols) {
      const idx = await getPriceIndexCached(priceCache, sym, start, end);
      const px = idx.get(date);
      if (px === undefined) throw new Error(`Missing price for ${sym} on ${date}`);
      const dollars = startingCash * weight;
      const qty = dollars / px;
      shares.set(sym, qty);
    }
    cash = 0;
  }

  async function portfolioValue(date: string): Promise<number> {
    let v = cash;
    for (const [sym, qty] of shares.entries()) {
      const idx = await getPriceIndexCached(priceCache, sym, start, end);
      const px = idx.get(date);
      if (px === undefined) continue;
      v += qty * px;
    }
    return v;
  }

  const points: BacktestPoint[] = [];
  const universes: BacktestResult["universes"] = [];
  const events: BacktestResult["events"] = [];

  for (let i = 0; i < dates.length; i++) {
    const date = dates[i];
    const riskOnToday = riskByDate.get(date) ?? true;

    if (i > 0) {
      const prevDate = dates[i - 1];
      const riskOnPrev = riskByDate.get(prevDate) ?? true;
      if (riskOnPrev !== riskOnToday) {
        if (i + 1 < dates.length) {
          pendingRegime = riskOnToday;
          pendingRegimeEffectiveIndex = i + 1;

          events.push({
            type: "risk_switch",
            signalDate: date,
            executionDate: dates[i + 1],
            riskOnAfter: riskOnToday,
          });
        }
      }
    }

    if (rebalanceDates.has(date)) {
      if (i + 1 < dates.length) {
        pendingUniverse = await getUniverseSymbolsForRebalanceDate(date);
        pendingUniverseEffectiveIndex = i + 1;

        universes.push({
          evaluationDate: date,
          executionDate: dates[i + 1],
          symbols: pendingUniverse,
        });

        events.push({
          type: "rebalance",
          evaluationDate: date,
          executionDate: dates[i + 1],
          symbols: pendingUniverse,
        });
      }
    }

    const shouldExecute =
      i === 0 ||
      (pendingUniverse !== null && pendingUniverseEffectiveIndex === i) ||
      (pendingRegime !== null && pendingRegimeEffectiveIndex === i);
    if (shouldExecute) {
      const effectiveRiskOn = pendingRegimeEffectiveIndex === i && pendingRegime !== null ? pendingRegime : riskOnToday;
      if (pendingUniverseEffectiveIndex === i && pendingUniverse) currentUniverse = pendingUniverse;

      await liquidate(date);
      if (effectiveRiskOn) {
        if (currentUniverse.length === 0) {
          currentUniverse = await getUniverseSymbolsForRebalanceDate(date);
        }
        await buyToWeights(date, currentUniverse);
      } else {
        await buyToWeights(date, [defensiveSymbol]);
      }

      pendingUniverse = null;
      pendingUniverseEffectiveIndex = null;
      pendingRegime = null;
      pendingRegimeEffectiveIndex = null;
    }

    points.push({
      date,
      value: await portfolioValue(date),
      riskOn: riskOnToday,
    });
  }

  const values = points.map((p) => p.value);
  const finalValue = values[values.length - 1];

  const spyPoints: Array<{ date: string; value: number }> = [];
  const spyValues: number[] = [];

  const firstSpyPrice = spyIdx.get(dates[0]);
  if (firstSpyPrice === undefined) {
    throw new Error(`Missing price for SPY on ${dates[0]}`);
  }

  for (const d of dates) {
    const px = spyIdx.get(d);
    if (px === undefined) {
      throw new Error(`Missing price for SPY on ${d}`);
    }
    const v = (params.initialCapital * px) / firstSpyPrice;
    spyPoints.push({ date: d, value: v });
    spyValues.push(v);
  }

  return {
    start: dates[0],
    end: dates[dates.length - 1],
    initialCapital: params.initialCapital,
    finalValue,
    cagr: computeCagr(params.initialCapital, finalValue, dates[0], dates[dates.length - 1]),
    maxDrawdown: computeMaxDrawdown(values),
    points,
    symbols: currentUniverse.length > 0 ? currentUniverse : [],
    universes,
    events,
    defensiveSymbol,
    benchmark: {
      symbol: "SPY",
      points: spyPoints,
      finalValue: spyValues[spyValues.length - 1],
      cagr: computeCagr(params.initialCapital, spyValues[spyValues.length - 1], dates[0], dates[dates.length - 1]),
      maxDrawdown: computeMaxDrawdown(spyValues),
    },
  };
}
