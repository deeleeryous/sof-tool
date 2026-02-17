import { SofLiveClient } from "@/app/SofLiveClient";

export default function Home() {
  return (
    <div className="min-h-screen bg-zinc-50 font-sans text-zinc-950 dark:bg-black dark:text-zinc-50">
      <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-6 py-10">
        <header className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-4">
            <h1 className="text-3xl font-semibold tracking-tight">SOF Strategy Dashboard</h1>
            <a
              className="text-sm font-medium text-blue-600 underline-offset-4 hover:underline dark:text-blue-400"
              href="/backtest"
            >
              Backtest
            </a>
          </div>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Survival of the Fittest: top 15 global companies by market cap + UPRO (equal weight), with QQQ weekly EMA 13/34 risk
            filter.
          </p>
        </header>

        <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-medium">Live signal + holdings</h2>
              <p className="text-sm text-zinc-600 dark:text-zinc-400">Pulled server-side from Financial Modeling Prep.</p>
            </div>
            <a
              className="text-sm font-medium text-blue-600 underline-offset-4 hover:underline dark:text-blue-400"
              href="/api/sof/live"
              target="_blank"
              rel="noreferrer"
            >
              View raw JSON
            </a>
          </div>

          <div className="mt-4">
            <SofLiveClient />
          </div>
        </section>
      </main>
    </div>
  );
}
