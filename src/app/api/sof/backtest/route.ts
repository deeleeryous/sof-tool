import { runBacktest } from "@/lib/backtest";

function badRequest(message: string) {
  return new Response(JSON.stringify({ error: message }), {
    status: 400,
    headers: { "content-type": "application/json" },
  });
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const start = url.searchParams.get("start");
    const end = url.searchParams.get("end");
    const initialCapitalRaw = url.searchParams.get("initialCapital") ?? "10000";

    if (!start || !end) {
      return badRequest("Missing required query params: start, end");
    }

    const initialCapital = Number(initialCapitalRaw);
    if (!Number.isFinite(initialCapital) || initialCapital <= 0) {
      return badRequest("initialCapital must be a positive number");
    }

    const result = await runBacktest({ start, end, initialCapital });
    return Response.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { "content-type": "application/json" },
    });
  }
}
