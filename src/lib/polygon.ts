import { requireEnv } from "@/lib/env";

const POLYGON_BASE_URL = "https://api.polygon.io";

export type PolygonEtfHolding = {
  ticker?: string;
  weight?: number;
  market_value?: number;
  shares?: number;
};

export type PolygonEtfHoldingsResponse = {
  results?: PolygonEtfHolding[];
  status?: string;
  request_id?: string;
};

async function polygonFetch<T>(path: string, params?: Record<string, string | number | boolean | undefined>): Promise<T> {
  const apiKey = requireEnv("POLYGON_API_KEY");
  const url = new URL(path, POLYGON_BASE_URL);

  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined) continue;
      url.searchParams.set(k, String(v));
    }
  }

  url.searchParams.set("apiKey", apiKey);

  const res = await fetch(url.toString(), {
    method: "GET",
    headers: { Accept: "application/json" },
    cache: "no-store",
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const safeUrl = new URL(url.toString());
    if (safeUrl.searchParams.has("apiKey")) safeUrl.searchParams.set("apiKey", "REDACTED");
    throw new Error(
      `Polygon request failed: ${res.status} ${res.statusText} (url: ${safeUrl.toString()})${text ? ` - ${text}` : ""}`,
    );
  }

  return (await res.json()) as T;
}

export async function getEtfHoldings(params: {
  ticker: string;
  date: string;
}): Promise<PolygonEtfHolding[]> {
  const resp = await polygonFetch<PolygonEtfHoldingsResponse>(
    `/v3/reference/etfs/${encodeURIComponent(params.ticker)}/holdings`,
    { date: params.date },
  );

  return resp.results ?? [];
}
