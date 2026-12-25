/**
 * Hubal scan demo: read public prediction markets (no key needed), pick
 * favourites in the 79-97% band, and ask the sealed-key agent to review
 * them. The scan itself never touches a credential; only the review
 * step goes through the Terminal 3 `act` path, where the provider key
 * stays inside the enclave.
 *
 * Honest limits: Hubal's band is a calibration check, not a proven
 * edge. Backtests (github.com/punkrock77-eth/hubal-agent) show market
 * prices in this band are already close to realised win rates. This
 * demo proves the sealed-key workflow on a real agent task, not
 * profitability. No orders are placed anywhere in this file.
 */

export interface ScanMarket {
  venue: "polymarket" | "kalshi";
  title: string;
  /** Favourite-side implied probability, 0..1. */
  favourite: number;
  side: "YES" | "NO";
  liquidity: number;
}

const BAND_MIN = 0.79;
const BAND_MAX = 0.97;

function num(v: unknown): number | null {
  const n = typeof v === "string" ? Number(v) : (v as number);
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, {
    headers: { "user-agent": "secretless-agent-hubal-demo/0.1" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  return res.json();
}

export async function scanPolymarket(limit = 50): Promise<ScanMarket[]> {
  const url =
    "https://gamma-api.polymarket.com/markets?active=true&closed=false" +
    `&order=volume24hr&ascending=false&limit=${limit}`;
  const rows = (await getJson(url)) as Array<Record<string, unknown>>;
  const out: ScanMarket[] = [];
  for (const m of Array.isArray(rows) ? rows : []) {
    let prices: unknown = m.outcomePrices;
    if (typeof prices === "string") {
      try { prices = JSON.parse(prices); } catch { continue; }
    }
    if (!Array.isArray(prices) || prices.length < 2) continue;
    const yes = num(prices[0]);
    const no = num(prices[1]);
    if (yes === null || no === null || yes < 0 || yes > 1 || no < 0 || no > 1) continue;
    out.push({
      venue: "polymarket",
      title: String(m.question ?? "").slice(0, 160),
      favourite: Math.max(yes, no),
      side: yes >= no ? "YES" : "NO",
      liquidity: num(m.liquidity) ?? 0,
    });
  }
  return out;
}

export async function scanKalshi(limit = 50): Promise<ScanMarket[]> {
  const url =
    "https://api.elections.kalshi.com/trade-api/v2/markets" +
    `?status=open&limit=${limit}&mve_filter=exclude`;
  const payload = (await getJson(url)) as { markets?: Array<Record<string, unknown>> };
  const out: ScanMarket[] = [];
  for (const m of payload.markets ?? []) {
    const px = (v: unknown): number | null => {
      const n = num(v);
      return n === null ? null : n > 1 ? n / 100 : n;
    };
    const ask = px(m.yes_ask_dollars ?? m.yes_ask);
    const bid = px(m.yes_bid_dollars ?? m.yes_bid);
    const last = px(m.last_price_dollars ?? m.last_price);
    let yes: number | null = null;
    if (ask !== null && bid !== null && bid > 0 && bid <= ask && ask < 1) yes = (ask + bid) / 2;
    else if (last !== null && last > 0 && last < 1) yes = last;
    if (yes === null) continue;
    out.push({
      venue: "kalshi",
      title: String(m.title ?? "").slice(0, 160),
      favourite: Math.max(yes, 1 - yes),
      side: yes >= 0.5 ? "YES" : "NO",
      liquidity: (num(m.yes_ask_size_fp) ?? 0) + (num(m.yes_bid_size_fp) ?? 0),
    });
  }
  return out;
}

/** Favourites inside the 79-97% band, most liquid first. */
export function bandFavourites(markets: ScanMarket[], top = 5): ScanMarket[] {
  return markets
    .filter((m) => m.favourite >= BAND_MIN && m.favourite <= BAND_MAX && m.title)
    .sort((a, b) => b.liquidity - a.liquidity)
    .slice(0, top);
}

export function buildHubalPrompt(picks: ScanMarket[], scanned: number): string {
  const prices = picks.map((m) => `[${m.venue}] ${m.side} ${(m.favourite * 100).toFixed(1)}%`).join(", ");
  // Titles stay local; venues and prices only. Contract max_tokens was
  // raised 512 -> 2048 on 25 Dec 2026 because the default free model
  // spends 400-1100 tokens reasoning before answering, which made
  // open-ended prompts fail inside the enclave at the old cap.
  return `Scan of ${scanned} live markets. Favourites in the 79-97% band: ${prices}. In at most 60 words: what this band means, why one loss at 97% erases many wins, why this list is not a trading signal without a proven edge.`;

}
