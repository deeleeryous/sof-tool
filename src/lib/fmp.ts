import { requireEnv } from "@/lib/env";

const FMP_BASE_URL = "https://financialmodelingprep.com";

export type FmpProfile = {
  symbol: string;
  companyName?: string;
  exchangeShortName?: string;
  currency?: string;
  isAdr?: boolean;
  mktCap?: number;
};

export type FmpHistoricalEodFull = {
  symbol: string;
  historical: Array<{ date: string; close: number; open?: number; high?: number; low?: number; volume?: number }>; 
};

async function fmpFetch<T>(path: string, params?: Record<string, string | number | boolean | undefined>): Promise<T> {
  const apiKey = requireEnv("FMP_API_KEY");
  const url = new URL(path, FMP_BASE_URL);

  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined) continue;
      url.searchParams.set(k, String(v));
    }
  }

  url.searchParams.set("apikey", apiKey);

  const res = await fetch(url.toString(), {
    method: "GET",
    headers: {
      Accept: "application/json",
    },
    cache: "no-store",
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");

    const safeUrl = new URL(url.toString());
    if (safeUrl.searchParams.has("apikey")) {
      safeUrl.searchParams.set("apikey", "REDACTED");
    }

    throw new Error(
      `FMP request failed: ${res.status} ${res.statusText} (url: ${safeUrl.toString()})${text ? ` - ${text}` : ""}`,
    );
  }

  return (await res.json()) as T;
}

export async function getStockScreener(params: {
  limit: number;
  isActivelyTrading?: boolean;
  isEtf?: boolean;
  isFund?: boolean;
  order?: "asc" | "desc";
  sort?: string;
}): Promise<Array<{ symbol: string; companyName?: string; marketCap?: number; exchange?: string; exchangeShortName?: string; isAdr?: boolean }>> {
  return fmpFetch<Array<{ symbol: string; companyName?: string; marketCap?: number; exchange?: string; exchangeShortName?: string; isAdr?: boolean }>>(
    "/stable/company-screener",
    params,
  );
}

export async function getCompanyProfile(symbol: string): Promise<FmpProfile | null> {
  const result = await fmpFetch<FmpProfile[]>("/stable/profile", { symbol });
  return result.length > 0 ? result[0] : null;
}

export async function getHistoricalEodFull(symbol: string): Promise<FmpHistoricalEodFull> {
  return fmpFetch<FmpHistoricalEodFull>("/stable/historical-price-eod/full", { symbol });
}
