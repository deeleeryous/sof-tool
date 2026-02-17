export type StooqDailyBar = {
  date: string;
  close: number;
};

export async function getStooqDailyCloses(symbol: string): Promise<StooqDailyBar[]> {
  const url = new URL("https://stooq.com/q/d/l/");
  url.searchParams.set("s", symbol);
  url.searchParams.set("i", "d");

  const res = await fetch(url.toString(), {
    method: "GET",
    headers: {
      Accept: "text/csv",
    },
    cache: "no-store",
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Stooq request failed: ${res.status} ${res.statusText}${text ? ` - ${text}` : ""}`);
  }

  const csv = await res.text();
  const lines = csv.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const header = lines[0].split(",").map((s) => s.trim().toLowerCase());
  const dateIdx = header.indexOf("date");
  const closeIdx = header.indexOf("close");

  if (dateIdx < 0 || closeIdx < 0) {
    throw new Error("Unexpected Stooq CSV format");
  }

  const out: StooqDailyBar[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",");
    const date = (cols[dateIdx] ?? "").trim();
    const close = Number((cols[closeIdx] ?? "").trim());
    if (!date || !Number.isFinite(close)) continue;
    out.push({ date, close });
  }

  return out;
}
