import * as XLSX from "xlsx";

export type SpyHolding = {
  symbol: string;
  weight: number;
};

const SPY_HOLDINGS_XLSX_URL =
  "https://www.ssga.com/library-content/products/fund-data/etfs/us/holdings-daily-us-en-spy.xlsx";

function normalizeSymbol(symbol: string): string {
  const s = symbol.trim().toUpperCase();
  return s.replaceAll(".", "-");
}

function findHeaderIndex(headers: string[], candidates: string[]): number {
  const lowered = headers.map((h) => h.trim().toLowerCase());
  for (const c of candidates) {
    const idx = lowered.indexOf(c);
    if (idx >= 0) return idx;
  }
  return -1;
}

export async function getSpyHoldings(): Promise<SpyHolding[]> {
  const res = await fetch(SPY_HOLDINGS_XLSX_URL, {
    method: "GET",
    cache: "no-store",
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`SSGA SPY holdings request failed: ${res.status} ${res.statusText}${text ? ` - ${text}` : ""}`);
  }

  const buf = await res.arrayBuffer();
  const workbook = XLSX.read(buf, { type: "array" });

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;

    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: null, raw: true });
    if (!Array.isArray(rows) || rows.length === 0) continue;

    const firstRow = rows[0];
    const headers = Object.keys(firstRow);

    const tickerKeyIdx = findHeaderIndex(headers, ["ticker", "ticker symbol", "symbol"]);
    const weightKeyIdx = findHeaderIndex(headers, ["weight", "weight (%)", "weight_percent", "percent of net assets"]);
    if (tickerKeyIdx < 0 || weightKeyIdx < 0) continue;

    const tickerKey = headers[tickerKeyIdx];
    const weightKey = headers[weightKeyIdx];

    const holdings: SpyHolding[] = [];

    for (const row of rows) {
      const t = row[tickerKey];
      const w = row[weightKey];

      if (typeof t !== "string" || t.trim().length === 0) continue;

      let weightNum: number | null = null;
      if (typeof w === "number" && Number.isFinite(w)) {
        weightNum = w;
      } else if (typeof w === "string") {
        const parsed = Number(w.replaceAll("%", "").trim());
        if (Number.isFinite(parsed)) weightNum = parsed;
      }

      if (weightNum === null) continue;

      holdings.push({ symbol: normalizeSymbol(t), weight: weightNum / 100 });
    }

    if (holdings.length > 0) {
      return holdings
        .filter((h) => Number.isFinite(h.weight) && h.weight > 0)
        .sort((a, b) => b.weight - a.weight);
    }
  }

  throw new Error("Unable to parse SPY holdings workbook");
}

export async function getTopHoldingsFromSpy(count: number): Promise<SpyHolding[]> {
  const holdings = await getSpyHoldings();
  return holdings.slice(0, count);
}
