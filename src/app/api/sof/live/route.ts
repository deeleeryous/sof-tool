import { computeSofLive } from "@/lib/sof";

export async function GET() {
  try {
    const data = await computeSofLive();
    return Response.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: {
        "content-type": "application/json",
      },
    });
  }
}
