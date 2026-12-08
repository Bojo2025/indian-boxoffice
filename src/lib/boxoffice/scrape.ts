import { HUNGAMA_PAGES, KOIMOI_PAGES, MOVIES, SACNILK_PAGES, dateForDay } from "./catalog";
import { deskDate } from "./format";
import type { Movie, Reading, TerritorySplit } from "./types";

export type ScrapedHeadline = {
  sourceId: string;
  title: string;
  url: string;
  publishedAt: string | null;
  summary: string;
};

export type WikiRow = {
  rank: number;
  title: string;
  language: string;
  worldwide: string;
  showing: boolean;
};

export type IngestResult = {
  headlines: ScrapedHeadline[];
  readings: Reading[];
  territories: TerritorySplit[];
  wikiRows: WikiRow[];
  discoveredMovies: Movie[];
  logs: { sourceId: string; status: string; detail: string }[];
};

/** Lifetime-only rows live on a sentinel date so they never collide with a daily unique key. */
export const LIFETIME_DATE = "2099-12-31";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";

function stripTags(s: string): string {
  return s
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function decodeHtml(s: string): string {
  return s
    .replace(/&#8377;/g, "\u20B9")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#039;/g, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n);
      return Number.isFinite(code) ? String.fromCharCode(code) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCharCode(code) : "";
    })
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&");
}

function decodeXml(s: string): string {
  return decodeHtml(
    s.replace(/<!\[CDATA\[/g, "").replace(/\]\]>/g, ""),
  ).trim();
}

function parseCr(raw: string | undefined | null): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/,/g, "").replace(/[^\d.]/g, "");
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/** Sacnilk amounts may be Crore (Cr) or Lakh (L). Desk stores crores. */
function parseMoneyToCr(amount: string | undefined | null, unit: string | undefined | null): number | null {
  const n = parseCr(amount);
  if (n == null) return null;
  const u = (unit ?? "Cr").trim().toLowerCase();
  if (u === "l" || u === "lakh" || u === "lakhs") return Math.round((n / 100) * 10000) / 10000;
  return n;
}

function foldTitle(s: string): string {
  return s
    .toLowerCase()
    .replace(/[:'’.]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function matchMovie(title: string): Movie | null {
  const f = foldTitle(title);
  if (!f) return null;
  for (const m of MOVIES) {
    if (foldTitle(m.title) === f) return m;
  }
  let best: Movie | null = null;
  for (const m of MOVIES) {
    const mf = foldTitle(m.title);
    if (mf.length <= 2) {
      if (new RegExp(`(?:^| )${mf}(?: |$)`).test(f)) return m;
      continue;
    }
    if (f.includes(mf) || (mf.length >= 8 && mf.includes(f))) {
      if (!best || mf.length > foldTitle(best.title).length) best = m;
    }
  }
  return best;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchText(url: string, timeoutMs = 15000, attempts = 4): Promise<string> {
  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        signal: ctrl.signal,
        headers: {
          "User-Agent": UA,
          Accept: "text/html,application/xhtml+xml,application/xml,application/json;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-IN,en;q=0.9",
          Referer: "https://www.google.com/",
        },
      });
      if (res.status === 429 || res.status === 503) {
        lastError = new Error(`HTTP ${res.status}`);
        const retryAfter = Number(res.headers.get("retry-after"));
        const backoff = Number.isFinite(retryAfter)
          ? retryAfter * 1000
          : Math.min(10_000, 700 * 2 ** (attempt - 1)) + Math.floor(Math.random() * 500);
        await sleep(backoff);
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return decodeHtml(await res.text());
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < attempts) {
        await sleep(Math.min(8_000, 500 * 2 ** (attempt - 1)));
      }
    } finally {
      clearTimeout(t);
    }
  }
  throw lastError ?? new Error("fetch failed");
}

async function runPool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  const n = Math.min(limit, Math.max(1, queue.length));
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (queue.length) {
        const item = queue.shift();
        if (item !== undefined) await fn(item);
      }
    }),
  );
}

function tableRows(html: string): string[][] {
  const tables = html.match(/<table[\s\S]*?<\/table>/gi) ?? [];
  const out: string[][] = [];
  for (const table of tables) {
    const rows = table.match(/<tr[\s\S]*?<\/tr>/gi) ?? [];
    for (const row of rows) {
      const cells = [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) =>
        stripTags(m[1]),
      );
      if (cells.length) out.push(cells);
    }
  }
  return out;
}

function discoveredId(title: string): string {
  return foldTitle(title).replace(/\s+/g, "-").slice(0, 80);
}

function discoveredLanguage(industry: string): string {
  const key = industry.toLowerCase();
  if (key.includes("bollywood")) return "Hindi";
  if (key.includes("kollywood")) return "Tamil";
  if (key.includes("tollywood")) return "Telugu";
  if (key.includes("mollywood")) return "Malayalam";
  if (key.includes("sandalwood")) return "Kannada";
  return industry || "Indian";
}

function dateFromAge(days: number): string {
  const date = new Date(`${deskDate()}T12:00:00+05:30`);
  date.setDate(date.getDate() - Math.max(0, days - 1));
  return date.toISOString().slice(0, 10);
}

function parseSacnilkIndex(html: string): { movie: Movie; reading: Reading }[] {
  const out: { movie: Movie; reading: Reading }[] = [];
  const seen = new Set<string>();

  // Sacnilk redesigned the theatrical board (late Oct 2026) around ds-lrow cards.
  const rows = html.match(/<li class="ds-lrow[^"]*"[^>]*>[\s\S]*?<\/li>/gi) ?? [];
  for (const row of rows) {
    const link =
      row.match(/href="\/movie\/([^"]+)"[^>]*class="[^"]*ds-lrow__name[^"]*"[^>]*>([\s\S]*?)<\/a>/i) ??
      row.match(/class="[^"]*ds-lrow__name[^"]*"[^>]*href="\/movie\/([^"]+)"[^>]*>([\s\S]*?)<\/a>/i) ??
      row.match(/href="\/movie\/([^"]+)"[\s\S]*?ds-lrow__name[^>]*>([\s\S]*?)<\/a>/i);
    if (!link) continue;
    const detailSlug = link[1];
    if (seen.has(detailSlug)) continue;
    const title = stripTags(link[2]).replace(/\s+/g, " ").replace(/\s*\([^)]*\)\s*$/, "").trim();
    const sub = stripTags(row.match(/class="[^"]*ds-sub[^"]*"[^>]*>([\s\S]*?)<\//i)?.[1] ?? "");
    const days = Number(sub.match(/Day\s+(\d+)/i)?.[1] ?? "");
    const fig = row.match(/class="[^"]*ds-fig[^"]*"[^>]*>\s*\u20B9\s*([\d,.]+)\s*(?:<small>)?\s*(Cr|L)/i);
    const latestDayNet = parseMoneyToCr(fig?.[1], fig?.[2]);
    const industry =
      title.match(/\((Bollywood|Kollywood|Tollywood|Mollywood|Sandalwood|Hollywood)\)/i)?.[1] ??
      stripTags(row).match(/\b(Bollywood|Kollywood|Tollywood|Mollywood|Sandalwood|Hollywood)\b/i)?.[1] ??
      "Indian";
    if (!title || !latestDayNet || !days) continue;
    seen.add(detailSlug);

    const id = discoveredId(title);
    const movie: Movie = {
      id,
      slug: detailSlug,
      title,
      language: discoveredLanguage(industry),
      industry,
      director: "—",
      starring: "—",
      releaseDate: dateFromAge(days),
      budgetCr: null,
      runtimeMin: null,
      synopsis: "Automatically discovered from Sacnilk's current theatrical board.",
      posterKey: id,
      status: "playing",
      verdict: "Pending",
    };
    out.push({
      movie,
      reading: {
        movieId: id,
        sourceId: "sacnilk",
        reportDate: deskDate(),
        dayNumber: days,
        indiaNet: latestDayNet,
        indiaGross: null,
        overseas: null,
        worldwide: null,
        screens: null,
        occupancy: null,
        note: "live scrape",
      },
    });
  }

  // Legacy movie-card markup (pre-redesign) — keep as fallback.
  if (!out.length) {
    const links = /href="(\/movie\/([^"]+))"/gi;
    let match: RegExpExecArray | null;
    while ((match = links.exec(html))) {
      const path = match[1];
      const start = html.lastIndexOf('<div class="movie-card', match.index);
      const next = html.indexOf('<div class="movie-card', match.index + path.length);
      const card = html.slice(start >= 0 ? start : match.index, next >= 0 ? next : match.index + 10000);
      const detailSlug = match[2];
      const titleRaw =
        card.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i)?.[1] ??
        card.match(/<div class="font-bold">([\s\S]*?)<\/div>/i)?.[1] ??
        "";
      const title = stripTags(titleRaw).replace(/\s+/g, " ").replace(/\s*\([^)]*\)\s*$/, "").trim();
      const industry =
        titleRaw.match(/\((Bollywood|Kollywood|Tollywood|Mollywood|Sandalwood|Hollywood)\)/i)?.[1] ??
        "Indian";
      const text = stripTags(card);
      const net = parseCr(text.match(/Net:\s*\u20B9\s*([\d,.]+)\s*Cr/i)?.[1]);
      const gross = parseCr(text.match(/Gross:\s*\u20B9\s*([\d,.]+)\s*Cr/i)?.[1]);
      const worldwide = parseCr(text.match(/WW:\s*\u20B9\s*([\d,.]+)\s*Cr/i)?.[1]);
      const days = Number(text.match(/Days:\s*(\d+)\s*Days/i)?.[1] ?? "");
      if (!title || !net || !worldwide || !days || seen.has(detailSlug)) continue;
      seen.add(detailSlug);
      const id = discoveredId(title);
      out.push({
        movie: {
          id,
          slug: detailSlug,
          title,
          language: discoveredLanguage(industry),
          industry,
          director: "—",
          starring: "—",
          releaseDate: dateFromAge(days),
          budgetCr: null,
          runtimeMin: null,
          synopsis: "Automatically discovered from Sacnilk's current theatrical board.",
          posterKey: id,
          status: "playing",
          verdict: "Pending",
        },
        reading: {
          movieId: id,
          sourceId: "sacnilk",
          reportDate: LIFETIME_DATE,
          dayNumber: days,
          indiaNet: net,
          indiaGross: gross,
          overseas: worldwide != null && gross != null ? Math.max(0, worldwide - gross) : null,
          worldwide,
          screens: null,
          occupancy: null,
          note: "live index",
        },
      });
    }
  }
  return out;
}

function parseRss(xml: string, sourceId: string): ScrapedHeadline[] {
  const items = xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? [];
  const out: ScrapedHeadline[] = [];
  for (const item of items.slice(0, 12)) {
    const title = decodeXml((item.match(/<title>([\s\S]*?)<\/title>/i) ?? [])[1] ?? "");
    const linkRaw = decodeXml((item.match(/<link>([\s\S]*?)<\/link>/i) ?? [])[1] ?? "");
    const url = stripTags(linkRaw).replace(/^https?:\/\/https?:\/\//, "https://");
    const date = decodeXml((item.match(/<pubDate>([\s\S]*?)<\/pubDate>/i) ?? [])[1] ?? "");
    const desc = stripTags(decodeXml((item.match(/<description>([\s\S]*?)<\/description>/i) ?? [])[1] ?? "")).slice(
      0,
      280,
    );
    if (!title || !url.startsWith("http")) continue;
    out.push({
      sourceId,
      title,
      url,
      publishedAt: date ? new Date(date).toISOString() : null,
      summary: desc,
    });
  }
  return out;
}

function parseWikiWikitext(wikitext: string): WikiRow[] {
  const rows: WikiRow[] = [];
  const chunks = wikitext.split(/\n\|-/).slice(1);
  let rank = 0;
  let carryLang = "";
  for (const chunk of chunks) {
    if (!chunk.includes("[[") || !/INR\|/.test(chunk)) continue;
    const titleMatch = chunk.match(/'{2,3}\[\[([^\]]+)\]\]'{2,3}/);
    if (!titleMatch) continue;
    const title = titleMatch[1].split("|").pop() ?? titleMatch[1];
    const langMatch = chunk.match(
      /\[\[([^\]]+?language[^\]]*)\|([^\]]+)\]\]|\[\[(Hindi|Tamil|Telugu|Kannada|Malayalam)\]\]/,
    );
    const language = langMatch ? langMatch[2] || langMatch[3] || carryLang : carryLang;
    if (language) carryLang = language;
    const amount = (chunk.match(/INR\|([^}]+)/) ?? [])[1]?.trim() ?? "";
    const showing = /#b6fcb6|currently showing/i.test(chunk);
    rank += 1;
    rows.push({ rank, title, language: language || "—", worldwide: amount, showing });
  }
  return rows;
}

function wikiAmountToCr(raw: string): number | null {
  const range = raw.match(/([\d,.]+)\s*[–-]\s*([\d,.]+)/);
  if (range) {
    const a = parseCr(range[1]);
    const b = parseCr(range[2]);
    if (a != null && b != null) return Math.round(((a + b) / 2) * 100) / 100;
  }
  return parseCr(raw);
}

function movieDayFallback(movie: Movie): number {
  return Math.max(
    1,
    Math.floor(
      (Date.parse(`${deskDate()}T12:00:00+05:30`) - Date.parse(`${movie.releaseDate}T12:00:00+05:30`)) /
        86_400_000,
    ) + 1,
  );
}

function clampHollywoodWorldwide(
  movie: Movie,
  worldwide: number | null,
  indiaGross: number | null,
): { value: number | null; note: string | null } {
  if (worldwide == null) return { value: null, note: null };
  if (movie.industry === "Hollywood" && indiaGross != null && worldwide > indiaGross * 2.5) {
    return {
      value: indiaGross,
      note: `Sacnilk reported WW \u20B9${worldwide} Cr; India desk keeps India gross \u20B9${indiaGross} Cr (global WW exceeds 2.5\u00d7 India gross)`,
    };
  }
  return { value: worldwide, note: null };
}

function parseSacnilkPage(
  html: string,
  movie: Movie,
): { readings: Reading[]; territories: TerritorySplit[] } {
  const text = stripTags(html);
  const readings: Reading[] = [];
  const seenDays = new Set<number>();
  let match: RegExpExecArray | null;

  // Late-2026 Sacnilk day-wise table (net/gross may be Cr or L):
  // "Day 1 Fri 23 Oct · 6,265 shows · 13.0% ₹4.10 Cr ₹4.83 Cr"
  // "Day 1 Fri 30 Oct · 1,240 shows · 22.0% ₹95 L ₹1.10 Cr"
  const modernDayRe =
    /Day\s+(\d+)\s+[A-Za-z]{3}\s+\d{1,2}\s+[A-Za-z]{3}(?:\s+\d{4})?\s*·\s*([\d,]+)\s*shows\s*·\s*([\d.]+)\s*%\s*\u20B9\s*([\d,.]+)\s*(Cr|L)\s*\u20B9\s*([\d,.]+)\s*(Cr|L)/g;
  while ((match = modernDayRe.exec(text))) {
    const day = Number(match[1]);
    const screens = Number(String(match[2]).replace(/,/g, ""));
    const occupancy = Number(match[3]);
    const indiaNet = parseMoneyToCr(match[4], match[5]);
    const indiaGross = parseMoneyToCr(match[6], match[7]);
    if (!day || indiaNet == null || seenDays.has(day)) continue;
    seenDays.add(day);
    readings.push({
      movieId: movie.id,
      sourceId: "sacnilk",
      reportDate: dateForDay(movie.releaseDate, day),
      dayNumber: day,
      indiaNet,
      indiaGross,
      overseas: null,
      worldwide: null,
      screens: Number.isFinite(screens) ? screens : null,
      occupancy: Number.isFinite(occupancy) ? occupancy : null,
      note: "live scrape",
    });
  }

  // Legacy Sacnilk day-wise table (parenthetical weekday labels).
  const dayRe =
    /Day\s+(\d+)(?:\s+\d{1,2}\s+[A-Za-z]{3,9})?\s*\([^)]+\)\s*\u20B9\s*([\d,.]+)\s*Cr\s*\u20B9\s*([\d,.]+)\s*Cr\s*([\d,]+)\s*([\d.]+)\s*%/g;
  while ((match = dayRe.exec(text))) {
    const day = Number(match[1]);
    const indiaGross = parseCr(match[2]);
    const indiaNet = parseCr(match[3]);
    const screens = Number(String(match[4]).replace(/,/g, ""));
    const occupancy = Number(match[5]);
    if (!day || indiaNet == null || seenDays.has(day)) continue;
    seenDays.add(day);
    readings.push({
      movieId: movie.id,
      sourceId: "sacnilk",
      reportDate: dateForDay(movie.releaseDate, day),
      dayNumber: day,
      indiaNet,
      indiaGross,
      overseas: null,
      worldwide: null,
      screens: Number.isFinite(screens) ? screens : null,
      occupancy: Number.isFinite(occupancy) ? occupancy : null,
      note: "live scrape",
    });
  }

  // Compact legacy cards: India nett + occupancy only.
  const compactDayRe =
    /Day\s+(\d+)(?:\s+\d{1,2}\s+[A-Za-z]{3,9}(?:\s+\d{4})?)?\s*\([^)]+\)\s*\u20B9\s*([\d,.]+)\s*Cr(?:\s+([\d.]+)\s*%|\s+Language Breakdown)/g;
  while ((match = compactDayRe.exec(text))) {
    const day = Number(match[1]);
    const indiaNet = parseCr(match[2]);
    if (!day || indiaNet == null || seenDays.has(day)) continue;
    seenDays.add(day);
    readings.push({
      movieId: movie.id,
      sourceId: "sacnilk",
      reportDate: dateForDay(movie.releaseDate, day),
      dayNumber: day,
      indiaNet,
      indiaGross: null,
      overseas: null,
      worldwide: null,
      screens: null,
      occupancy: match[3] ? Number(match[3]) : null,
      note: "live scrape",
    });
  }

  const life =
    text.match(
      /worldwide collections of\s*\u20B9\s*([\d,.]+)\s*Cr\s*\(\s*India Gross:\s*\u20B9\s*([\d,.]+)\s*Cr\s*,\s*Overseas:\s*\u20B9\s*([\d,.]+)\s*Cr[\s\S]{0,120}?\u20B9\s*([\d,.]+)\s*Cr in net/i,
    ) ??
    text.match(
      /Worldwide gross\s*\u20B9\s*([\d,.]+)\s*(Cr|L)\s*India net\s*\u20B9\s*([\d,.]+)\s*(Cr|L)\s*India gross\s*\u20B9\s*([\d,.]+)\s*(Cr|L)(?:\s*Overseas\s*\u20B9\s*([\d,.]+)\s*(Cr|L))?/i,
    ) ??
    text.match(
      /worldwide gross after\s+\d+\s+days is\s*\u20B9\s*([\d,.]+)\s*Cr\s*:\s*India gross\s*\u20B9\s*([\d,.]+)\s*Cr\s*\(\s*\u20B9\s*([\d,.]+)\s*Cr net/i,
    );

  if (life) {
    // Groups differ by pattern:
    // legacy: ww, indiaGross, overseas, indiaNet
    // card:   ww, wwU, indiaNet, netU, indiaGross, grossU, overseas?, overseasU?
    // after:  ww, indiaGross, indiaNet
    let worldwideRaw: number | null;
    let indiaGross: number | null;
    let overseasRaw: number | null;
    let indiaNet: number | null;
    if (/Worldwide gross\s*\u20B9/i.test(life[0]) && /India net\s*\u20B9/i.test(life[0])) {
      worldwideRaw = parseMoneyToCr(life[1], life[2]);
      indiaNet = parseMoneyToCr(life[3], life[4]);
      indiaGross = parseMoneyToCr(life[5], life[6]);
      overseasRaw = parseMoneyToCr(life[7], life[8]);
    } else if (/worldwide gross after/i.test(life[0])) {
      worldwideRaw = parseCr(life[1]);
      indiaGross = parseCr(life[2]);
      indiaNet = parseCr(life[3]);
      overseasRaw =
        worldwideRaw != null && indiaGross != null ? Math.max(0, worldwideRaw - indiaGross) : null;
    } else {
      worldwideRaw = parseCr(life[1]);
      indiaGross = parseCr(life[2]);
      overseasRaw = parseCr(life[3]);
      indiaNet = parseCr(life[4]);
    }
    const clamped = clampHollywoodWorldwide(movie, worldwideRaw, indiaGross);
    const worldwide = clamped.value;
    const overseas =
      movie.industry === "Hollywood" && overseasRaw != null && indiaGross != null && overseasRaw > indiaGross * 2.5
        ? null
        : overseasRaw;
    const lastDay = readings.length
      ? readings.reduce((a, b) => (a.dayNumber >= b.dayNumber ? a : b)).dayNumber
      : movieDayFallback(movie);
    readings.push({
      movieId: movie.id,
      sourceId: "sacnilk",
      reportDate: LIFETIME_DATE,
      dayNumber: lastDay,
      indiaNet,
      indiaGross,
      overseas,
      worldwide,
      screens: null,
      occupancy: null,
      note: clamped.note
        ? `lifetime live · ${clamped.note}`
        : "lifetime live",
    });
  } else {
    // Totals row: "Total · 8 days ₹33.75 Cr ₹40.28 Cr" or "₹95 L ₹1.10 Cr"
    const total = text.match(
      /Total\s*·\s*(\d+)\s*days\s*\u20B9\s*([\d,.]+)\s*(Cr|L)\s*\u20B9\s*([\d,.]+)\s*(Cr|L)/i,
    );
    if (total) {
      const indiaNet = parseMoneyToCr(total[2], total[3]);
      const indiaGross = parseMoneyToCr(total[4], total[5]);
      const lastDay = Number(total[1]) || movieDayFallback(movie);
      readings.push({
        movieId: movie.id,
        sourceId: "sacnilk",
        reportDate: LIFETIME_DATE,
        dayNumber: lastDay,
        indiaNet,
        indiaGross,
        overseas: null,
        worldwide: indiaGross,
        screens: null,
        occupancy: null,
        note: "lifetime live",
      });
    }
  }

  const territories: TerritorySplit[] = [];
  const langBlock = text.match(
    /Day 1 \([^)]+\)[\s\S]{0,200}?Language-wise Breakdown([\s\S]{0,500}?)(?:Day 2|Market Analysis|$)/i,
  );
  if (langBlock) {
    const langRe = /(Hindi|Kannada|Telugu|Tamil|Malayalam)\s*\u20B9\s*[\d,.]+\s*Cr\s*\u20B9\s*([\d,.]+)\s*Cr/g;
    let lm: RegExpExecArray | null;
    while ((lm = langRe.exec(langBlock[1]))) {
      const indiaNet = parseCr(lm[2]);
      if (indiaNet == null) continue;
      territories.push({
        movieId: movie.id,
        reportDate: movie.releaseDate,
        territory: lm[1],
        indiaNet,
      });
    }
  }

  return { readings, territories };
}

function parseHungamaTable(html: string): Reading[] {
  const out: Reading[] = [];
  for (const cells of tableRows(html)) {
    if (cells.length < 6 || /rank/i.test(cells[0] ?? "")) continue;
    const movie = matchMovie(cells[1] ?? "");
    if (!movie) continue;
    const indiaNet = parseCr(cells[2]);
    const indiaGross = parseCr(cells[3]);
    const overseas = parseCr(cells[4]);
    const worldwide = parseCr(cells[5]);
    if (worldwide == null && indiaNet == null) continue;
    out.push({
      movieId: movie.id,
      sourceId: "hungama",
      reportDate: LIFETIME_DATE,
      dayNumber: movieDayFallback(movie),
      indiaNet,
      indiaGross,
      overseas,
      worldwide,
      screens: null,
      occupancy: null,
      note: "lifetime live",
    });
  }
  return out;
}

const MONTHS: Record<string, string> = {
  jan: "01",
  feb: "02",
  mar: "03",
  apr: "04",
  may: "05",
  jun: "06",
  jul: "07",
  aug: "08",
  sep: "09",
  oct: "10",
  nov: "11",
  dec: "12",
};

function parseHungamaDate(raw: string): string | null {
  const m = raw.match(/(\d{1,2})-([A-Za-z]{3})-(\d{4})/);
  if (!m) return null;
  const month = MONTHS[m[2].toLowerCase()];
  if (!month) return null;
  return `${m[3]}-${month}-${m[1].padStart(2, "0")}`;
}

function parseHungamaMoviePage(html: string, movie: Movie): Reading[] {
  const out: Reading[] = [];
  const seenDays = new Set<number>();
  for (const cells of tableRows(html)) {
    const label = cells[0] ?? "";
    const dayMatch = label.match(/^Day\s+(\d+)$/i);
    if (!dayMatch || cells.length < 4) continue;
    const amountRaw = cells[2] ?? "";
    // India nett tables print "₹90 cr.". Overseas tables print raw dollars / tickets.
    if (!/\u20B9|\bcr\.?\b|\brs\.?\b/i.test(amountRaw)) continue;
    const day = Number(dayMatch[1]);
    if (seenDays.has(day)) continue;
    const indiaNet = parseCr(amountRaw);
    if (indiaNet == null || indiaNet <= 0 || indiaNet > 400) continue;
    const reportDate = parseHungamaDate(cells[1] ?? "") ?? dateForDay(movie.releaseDate, day);
    const screens = Number(String(cells[4] ?? "").replace(/,/g, ""));
    const occupancy = parseCr(cells[5]);
    seenDays.add(day);
    out.push({
      movieId: movie.id,
      sourceId: "hungama",
      reportDate,
      dayNumber: day,
      indiaNet,
      indiaGross: null,
      overseas: null,
      worldwide: null,
      screens: Number.isFinite(screens) && screens > 10 ? screens : null,
      occupancy: occupancy != null && occupancy <= 100 ? occupancy : null,
      note: "live scrape · Hungama nett (often Hindi-weighted); India gross not scraped",
    });
  }
  return out;
}

function parsePinkvilla(html: string): ScrapedHeadline[] {
  const out: ScrapedHeadline[] = [];
  const seen = new Set<string>();
  const re = /<a[^>]+href="(https:\/\/www\.pinkvilla\.com[^"]*box-office[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const url = m[1].split("?")[0];
    const title = stripTags(m[2]);
    if (!title || title.length < 18 || seen.has(url)) continue;
    if (!/box office|collection|crore|\u20B9/i.test(title)) continue;
    seen.add(url);
    out.push({
      sourceId: "pinkvilla",
      title,
      url,
      publishedAt: new Date().toISOString(),
      summary: "Pinkvilla box-office desk",
    });
    if (out.length >= 10) break;
  }
  return out;
}

/** Soft lifetime reading from a newsroom headline that cites a crore figure. */
function readingFromHeadline(sourceId: string, title: string, _url: string): Reading | null {
  const movie = matchMovie(title);
  if (!movie) return null;
  const gross = title.match(
    /(?:earns?|collects?|grosses?|makes?|clocks?|nets?)\s*(?:rs\.?|₹)?\s*([\d,.]+)\s*cr/i,
  );
  const net = title.match(/([\d,.]+)\s*cr(?:ore)?\s*(?:india\s*)?nett?/i);
  const indiaNet = parseCr(net?.[1] ?? "");
  const indiaGross = parseCr(gross?.[1] ?? "");
  if (indiaNet == null && indiaGross == null) return null;
  return {
    movieId: movie.id,
    sourceId,
    reportDate: LIFETIME_DATE,
    dayNumber: movieDayFallback(movie),
    indiaNet,
    indiaGross,
    overseas: null,
    worldwide: indiaGross,
    screens: null,
    occupancy: null,
    note: "lifetime live · newsroom headline estimate",
  };
}

function parseKoimoiPage(html: string, movie: Movie): Reading[] {
  const text = stripTags(html);
  const out: Reading[] = [];
  const dayRe =
    /Day\s+(\d+)\s*[:-]?\s*(?:\([^)]+\)\s*)?(?:₹|Rs\.?)\s*([\d,.]+)\s*Cr/gi;
  let match: RegExpExecArray | null;
  const seen = new Set<number>();
  while ((match = dayRe.exec(text))) {
    const day = Number(match[1]);
    const indiaNet = parseCr(match[2]);
    if (!day || seen.has(day) || indiaNet == null || indiaNet <= 0 || indiaNet > 400) continue;
    seen.add(day);
    out.push({
      movieId: movie.id,
      sourceId: "koimoi",
      reportDate: dateForDay(movie.releaseDate, day),
      dayNumber: day,
      indiaNet,
      indiaGross: null,
      overseas: null,
      worldwide: null,
      screens: null,
      occupancy: null,
      note: "live scrape · Koimoi nett; India gross not scraped",
    });
  }

  const lifeWw = text.match(/worldwide[^.]{0,60}?(?:₹|Rs\.?)\s*([\d,.]+)\s*Cr/i);
  const lifeNet = text.match(/India\s*(?:Net|Nett)[^.]{0,40}?(?:₹|Rs\.?)\s*([\d,.]+)\s*Cr/i);
  const worldwide = parseCr(lifeWw?.[1] ?? "");
  const indiaNet = parseCr(lifeNet?.[1] ?? "");
  if (indiaNet != null || worldwide != null) {
    out.push({
      movieId: movie.id,
      sourceId: "koimoi",
      reportDate: LIFETIME_DATE,
      dayNumber: out.at(-1)?.dayNumber ?? movieDayFallback(movie),
      indiaNet: indiaNet ?? null,
      indiaGross: null,
      overseas: null,
      worldwide: worldwide ?? null,
      screens: null,
      occupancy: null,
      note: "lifetime live",
    });
  }
  return out;
}

function wikiReadings(rows: WikiRow[]): Reading[] {
  const out: Reading[] = [];
  for (const row of rows) {
    const movie = matchMovie(row.title);
    if (!movie) continue;
    const worldwide = wikiAmountToCr(row.worldwide);
    if (worldwide == null) continue;
    out.push({
      movieId: movie.id,
      sourceId: "wikipedia",
      reportDate: LIFETIME_DATE,
      dayNumber: movieDayFallback(movie),
      indiaNet: null,
      indiaGross: null,
      overseas: null,
      worldwide,
      screens: null,
      occupancy: null,
      note: row.showing ? "lifetime live · currently showing" : "lifetime live",
    });
  }
  return out;
}

function parseBoiHome(html: string): { url: string; title: string }[] {
  const out: { url: string; title: string }[] = [];
  const re = /href="(report-details\.php\?articleid=\d+)"[^>]*>([^<]+)/gi;
  let m: RegExpExecArray | null;
  const seen = new Set<string>();
  while ((m = re.exec(html))) {
    const path = m[1];
    const title = stripTags(decodeHtml(m[2]));
    if (seen.has(path) || title.length < 12) continue;
    seen.add(path);
    out.push({ url: `https://www.boxofficeindia.com/${path}`, title });
  }
  return out.slice(0, 8);
}

function parseBoiArticle(html: string, title: string, url: string): { headline: ScrapedHeadline; reading: Reading | null } {
  const text = stripTags(html);
  const movie = matchMovie(title);
  const allIndia = text.match(/all India collections[^.]{0,60}?([\d,.]+)\s*crore nett/i);
  const firstWeek = text.match(/first week of\s+([\d,.]+)\s*crore nett/i);
  const indiaNet = parseCr(allIndia?.[1] ?? firstWeek?.[1] ?? "");
  const summary = text.slice(text.search(/had a |collected |The film/i), text.search(/had a |collected |The film/i) + 280) || title;
  const headline: ScrapedHeadline = {
    sourceId: "boi",
    title,
    url,
    publishedAt: new Date().toISOString(),
    summary: summary.replace(/\s+/g, " ").trim().slice(0, 280),
  };
  if (!movie || indiaNet == null) return { headline, reading: null };
  return {
    headline,
    reading: {
      movieId: movie.id,
      sourceId: "boi",
      reportDate: LIFETIME_DATE,
      dayNumber: movieDayFallback(movie),
      indiaNet,
      indiaGross: null,
      overseas: null,
      worldwide: null,
      screens: null,
      occupancy: null,
      note: allIndia ? "lifetime live · BOI all-India nett" : "lifetime live · BOI week nett",
    },
  };
}

/** Fill real metadata for an auto-discovered film from its Sacnilk /movie/ page. */
function applySacnilkMovieMeta(html: string, movie: Movie): void {
  const text = stripTags(html);
  const lang = text.match(/Languages?:\s*([A-Za-z]+)/)?.[1];
  if (lang && !/^indian$/i.test(lang)) movie.language = lang;
  const rel = text.match(/Theatrical Release:\s*(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})/);
  if (rel) {
    const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
    const m = months.indexOf(rel[2].toLowerCase());
    if (m >= 0) movie.releaseDate = `${rel[3]}-${String(m + 1).padStart(2, "0")}-${rel[1].padStart(2, "0")}`;
  }
  const director = text.match(/Director:\s*(.+?)\s*(?:🏢|Production:|⚡|Quick Stats)/u)?.[1];
  if (director && director.length < 80) movie.director = director.trim();
  const castStart = html.indexOf(">Cast</h4>");
  if (castStart >= 0) {
    const castEnd = html.indexOf("👥", castStart);
    const block = html.slice(castStart, castEnd > castStart ? castEnd : castStart + 20000);
    const names = [...block.matchAll(/title="View ([^"]{2,60}) details"/g)].map((m) => decodeHtml(m[1]).trim());
    const unique = [...new Set(names)].slice(0, 4);
    if (unique.length) movie.starring = unique.join(", ");
  }
  if (/automatically discovered/i.test(movie.synopsis)) movie.synopsis = "";
}

/** Use the page's Quick Stats (Total Gross / India Net / Overseas) for the lifetime row. */
function applySacnilkQuickStats(html: string, movie: Movie, readings: Reading[]): void {
  const text = stripTags(html);
  const gross = text.match(/Total Gross:\s*\u20B9\s*([\d,.]+)\s*(Cr|L)/i);
  const net = text.match(/India Net:\s*\u20B9\s*([\d,.]+)\s*(Cr|L)/i);
  const overseas = text.match(/Overseas:\s*\u20B9\s*([\d,.]+)\s*(Cr|L)/i);
  const worldwide = gross ? parseMoneyToCr(gross[1], gross[2]) : null;
  if (worldwide == null) return;
  const life = readings.find((r) => r.note.startsWith("lifetime"));
  const indiaNet = net ? parseMoneyToCr(net[1], net[2]) : (life?.indiaNet ?? null);
  const ov = overseas ? parseMoneyToCr(overseas[1], overseas[2]) : null;
  if (life) {
    life.worldwide = worldwide;
    if (ov != null) life.overseas = ov;
    if (indiaNet != null) life.indiaNet = Math.max(life.indiaNet ?? 0, indiaNet);
  } else {
    readings.push({
      movieId: movie.id,
      sourceId: "sacnilk",
      reportDate: LIFETIME_DATE,
      dayNumber: Math.max(0, ...readings.map((r) => r.dayNumber).filter((d) => d < 9000)) || movieDayFallback(movie),
      indiaNet,
      indiaGross: worldwide != null && ov != null ? Math.max(0, worldwide - ov) : null,
      overseas: ov,
      worldwide,
      screens: null,
      occupancy: null,
      note: "lifetime live",
    });
  }
}

export async function ingestLiveSources(): Promise<IngestResult> {
  const logs: IngestResult["logs"] = [];
  const headlines: ScrapedHeadline[] = [];
  const readings: Reading[] = [];
  const territories: TerritorySplit[] = [];
  const discoveredMovies: Movie[] = [];
  let wikiRows: WikiRow[] = [];

  const jobs: { sourceId: string; run: () => Promise<void> }[] = [
    {
      sourceId: "sacnilk",
      run: async () => {
        const html = await fetchText("https://www.sacnilk.com/box-office-collections");
        const indexRows = parseSacnilkIndex(html);
        const coveredIds = new Set(SACNILK_PAGES.map((p) => p.movieId));
        const dayWiseJobs: Movie[] = [];

        for (const row of indexRows) {
          const matched = matchMovie(row.movie.title);
          if (matched) {
            // Index hit a catalog title — keep the Sacnilk slug for day-wise scrape when
            // the film is not already covered by SACNILK_PAGES (closed/stale catalog
            // entries used to swallow big openers like Drishyam 3 entirely).
            readings.push({ ...row.reading, movieId: matched.id });
            if (!coveredIds.has(matched.id)) {
              dayWiseJobs.push({ ...matched, slug: row.movie.slug });
              coveredIds.add(matched.id);
            }
          } else {
            discoveredMovies.push(row.movie);
            readings.push(row.reading);
            dayWiseJobs.push(row.movie);
          }
        }

        await runPool(dayWiseJobs, 4, async (movie) => {
          const pageSlug = movie.slug.replace(/_2026$/i, "").toLowerCase();
          const isDiscovered = discoveredMovies.includes(movie);
          try {
            // Many new releases have no "..._Day_Wise_Worldwide" news article (404), which used to
            // leave them with a single index row (latest day only) and no Day 1, Day 2… table.
            // Fall back to the film's /movie/<slug> page, which carries the same day-wise table.
            let parsed: { readings: Reading[]; territories: TerritorySplit[] } = { readings: [], territories: [] };
            try {
              const detail = await fetchText(
                `https://www.sacnilk.com/news/${pageSlug}_2026_Box_Office_Collection_Day_Wise_Worldwide`,
                15000,
                2,
              );
              parsed = parseSacnilkPage(detail, movie);
            } catch {
              parsed = { readings: [], territories: [] };
            }
            const needTable = !parsed.readings.some((r) => r.note === "live scrape");
            if (needTable || isDiscovered) {
              const moviePage = await fetchText(`https://www.sacnilk.com/movie/${movie.slug}`, 15000, 2).catch(() => "");
              if (moviePage && isDiscovered) applySacnilkMovieMeta(moviePage, movie);
              if (moviePage && needTable) {
                parsed = parseSacnilkPage(moviePage, movie);
                applySacnilkQuickStats(moviePage, movie, parsed.readings);
              }
            }
            if (!parsed.readings.length) throw new Error("No day-wise rows");
            // Drop the index-only latest-day row once the full table is in hand.
            if (parsed.readings.some((r) => r.note === "live scrape")) {
              for (let i = readings.length - 1; i >= 0; i--) {
                if (readings[i].movieId === movie.id && readings[i].sourceId === "sacnilk") readings.splice(i, 1);
              }
            }
            readings.push(...parsed.readings);
            const lastDaily = parsed.readings.filter((r) => r.note === "live scrape").at(-1);
            headlines.push({
              sourceId: "sacnilk",
              title: `${movie.title}: Sacnilk discovered live`,
              url: `https://www.sacnilk.com/news/${pageSlug}_2026_Box_Office_Collection_Day_Wise_Worldwide`,
              publishedAt: new Date().toISOString(),
              summary: `Auto-discovered ${movie.industry} title. Latest reported India net \u20B9${lastDaily?.indiaNet ?? "—"} Cr.`,
            });
          } catch {
            headlines.push({
              sourceId: "sacnilk",
              title: `${movie.title}: Sacnilk discovered`,
              url: `https://www.sacnilk.com/movie/${movie.slug}`,
              publishedAt: new Date().toISOString(),
              summary: `Auto-discovered ${movie.industry} title. Current board India net \u20B9${readings.find((r) => r.movieId === movie.id)?.indiaNet ?? "—"} Cr.`,
            });
          }
        });
      },
    },
    ...SACNILK_PAGES.map((page) => ({
      sourceId: "sacnilk" as const,
      run: async () => {
        const movie = MOVIES.find((m) => m.id === page.movieId);
        if (!movie) throw new Error(`Unknown movie ${page.movieId}`);
        try {
          const newsSlug = page.slug.toLowerCase();
          const html = await fetchText(`https://www.sacnilk.com/news/${newsSlug}`);
          const parsed = parseSacnilkPage(html, movie);
          if (!parsed.readings.length) throw new Error("No day-wise rows");
          readings.push(...parsed.readings);
          territories.push(...parsed.territories);
          const lastDaily = parsed.readings.filter((r) => r.note === "live scrape").at(-1);
          const life = parsed.readings.find((r) => r.note.startsWith("lifetime"));
          headlines.push({
            sourceId: "sacnilk",
            title: `${movie.title}: Sacnilk ${parsed.readings.filter((r) => r.note === "live scrape").length} days, India net \u20B9${life?.indiaNet ?? lastDaily?.indiaNet} Cr`,
            url: `https://www.sacnilk.com/news/${newsSlug}`,
            publishedAt: new Date().toISOString(),
            summary: `Live day-wise pull. Last day ${lastDaily?.dayNumber ?? "—"}. WW \u20B9${life?.worldwide ?? "—"} Cr.`,
          });
        } catch (err) {
          const detail = err instanceof Error ? err.message : "Failed";
          throw new Error(`${page.movieId}: ${detail}`);
        }
      },
    })),
    {
      sourceId: "hungama",
      run: async () => {
        const html = await fetchText(
          "https://www.bollywoodhungama.com/box-office-collections/worldwide/2026/",
        );
        const parsed = parseHungamaTable(html);
        if (!parsed.length) throw new Error("Worldwide table empty");
        readings.push(...parsed);
        headlines.push({
          sourceId: "hungama",
          title: `Hungama 2026 worldwide: ${parsed.length} titles matched`,
          url: "https://www.bollywoodhungama.com/box-office-collections/worldwide/2026/",
          publishedAt: new Date().toISOString(),
          summary: parsed
            .slice(0, 5)
            .map((r) => `${r.movieId} \u20B9${r.worldwide} Cr WW`)
            .join(" \u00b7 "),
        });
      },
    },
    ...HUNGAMA_PAGES.map((page) => ({
      sourceId: "hungama" as const,
      run: async () => {
        const movie = MOVIES.find((m) => m.id === page.movieId);
        if (!movie) throw new Error(`Unknown movie ${page.movieId}`);
        const html = await fetchText(`https://www.bollywoodhungama.com/movie/${page.slug}/box-office/`);
        const parsed = parseHungamaMoviePage(html, movie);
        if (!parsed.length) return;
        readings.push(...parsed);
      },
    })),
    {
      sourceId: "wikipedia",
      run: async () => {
        const json = await fetchText(
          "https://en.wikipedia.org/w/api.php?action=parse&page=List_of_Indian_films_of_2026&prop=wikitext&format=json&formatversion=2",
        );
        const parsed = JSON.parse(json) as { parse?: { wikitext?: string } };
        wikiRows = parseWikiWikitext(parsed.parse?.wikitext ?? "");
        readings.push(...wikiReadings(wikiRows));
        if (wikiRows[0]) {
          headlines.push({
            sourceId: "wikipedia",
            title: `Wikipedia 2026 ranking: ${wikiRows[0].title} leads at ${wikiRows[0].worldwide}`,
            url: "https://en.wikipedia.org/wiki/List_of_Indian_films_of_2026",
            publishedAt: new Date().toISOString(),
            summary: wikiRows
              .slice(0, 6)
              .map((r) => `${r.rank}. ${r.title} (${r.language}) ${r.worldwide}`)
              .join(" \u00b7 "),
          });
        }
      },
    },
    {
      sourceId: "etimes",
      run: async () => {
        const xml = await fetchText("https://timesofindia.indiatimes.com/rssfeeds/1081479906.cms");
        const items = parseRss(xml, "etimes");
        if (!items.length) throw new Error("ETimes RSS empty");
        headlines.push(...items);
      },
    },
    {
      sourceId: "express",
      run: async () => {
        try {
          const xml = await fetchText("https://indianexpress.com/section/entertainment/feed/");
          const items = parseRss(xml, "express");
          if (items.length) {
            headlines.push(...items);
            return;
          }
        } catch {
          /* Express RSS is often 403; fall through to The Hindu, still labelled as wires. */
        }
        const xml = await fetchText("https://www.thehindu.com/entertainment/movies/feeder/default.rss");
        const items = parseRss(xml, "express").filter((h) =>
          /box office|collection|toxic|awarapan|vishwanath|irumudi|dhurandhar|cinema|film/i.test(
            `${h.title} ${h.summary}`,
          ),
        );
        const picked = items.length ? items : parseRss(xml, "express").slice(0, 4);
        if (!picked.length) throw new Error("No entertainment headlines");
        headlines.push(
          ...picked.map((h) => ({
            ...h,
            summary: `${h.summary} (The Hindu feed; Indian Express RSS blocked)`,
          })),
        );
      },
    },
    {
      sourceId: "pinkvilla",
      run: async () => {
        const html = await fetchText("https://www.pinkvilla.com/entertainment/box-office");
        const items = parsePinkvilla(html);
        if (!items.length) throw new Error("No box-office headlines");
        headlines.push(...items);
        for (const item of items) {
          const soft = readingFromHeadline("pinkvilla", item.title, item.url);
          if (soft) readings.push(soft);
        }
      },
    },
    ...KOIMOI_PAGES.map((page) => ({
      sourceId: "koimoi" as const,
      run: async () => {
        const movie = MOVIES.find((m) => m.id === page.movieId);
        if (!movie) throw new Error(`Unknown movie ${page.movieId}`);
        const html = await fetchText(
          `https://www.koimoi.com/box-office/daily-breakdown/${page.slug}/`,
        );
        const parsed = parseKoimoiPage(html, movie);
        if (!parsed.length) throw new Error("No day-wise rows");
        readings.push(...parsed);
        const lastDaily = parsed.filter((r) => r.note === "live scrape").at(-1);
        const life = parsed.find((r) => r.note.startsWith("lifetime"));
        headlines.push({
          sourceId: "koimoi",
          title: `${movie.title}: Koimoi ${parsed.filter((r) => r.note === "live scrape").length} days`,
          url: `https://www.koimoi.com/box-office/daily-breakdown/${page.slug}/`,
          publishedAt: new Date().toISOString(),
          summary: `Live day-wise pull. Last day ${lastDaily?.dayNumber ?? "—"}. India net \u20B9${life?.indiaNet ?? lastDaily?.indiaNet ?? "—"} Cr.`,
        });
      },
    })),
    {
      sourceId: "boi",
      run: async () => {
        const home = await fetchText("https://www.boxofficeindia.com/");
        const links = parseBoiHome(home);
        if (!links.length) throw new Error("No BOI report links");
        let readingsN = 0;
        await runPool(links.slice(0, 8), 3, async (link) => {
          try {
            const html = await fetchText(link.url);
            const parsed = parseBoiArticle(html, link.title, link.url);
            headlines.push(parsed.headline);
            if (parsed.reading) {
              readings.push(parsed.reading);
              readingsN += 1;
            }
          } catch {
            headlines.push({
              sourceId: "boi",
              title: link.title,
              url: link.url,
              publishedAt: new Date().toISOString(),
              summary: "Box Office India trade note",
            });
          }
        });
        if (readingsN === 0 && !headlines.some((h) => h.sourceId === "boi")) {
          throw new Error("BOI articles empty");
        }
      },
    },
  ];

  const jobNotes: { sourceId: string; ok: boolean; detail: string }[] = [];

  // Keep Sacnilk concurrency modest — their edge returns HTTP 429 under burst
  // traffic, which previously starved late pages like Drishyam 3.
  await runPool(jobs, 4, async (job) => {
    try {
      await job.run();
      jobNotes.push({
        sourceId: job.sourceId,
        ok: true,
        detail: "Fetched",
      });
    } catch (err) {
      const detail = err instanceof Error ? err.message : "Failed";
      jobNotes.push({ sourceId: job.sourceId, ok: false, detail });
    }
  });

  const bySource = new Map<string, { ok: number; fail: number; details: string[] }>();
  for (const note of jobNotes) {
    const cur = bySource.get(note.sourceId) ?? { ok: 0, fail: 0, details: [] };
    if (note.ok) cur.ok += 1;
    else cur.fail += 1;
    cur.details.push(note.detail);
    bySource.set(note.sourceId, cur);
  }
  for (const [sourceId, cur] of bySource) {
    const n = readings.filter((r) => r.sourceId === sourceId).length;
    if (cur.ok) {
      logs.push({
        sourceId,
        status: "ok",
        detail: n
          ? `${n} collection rows from ${cur.ok} live pull${cur.ok === 1 ? "" : "s"}${cur.fail ? `, ${cur.fail} page(s) missed` : ""}`
          : `Fetched ${cur.ok} page${cur.ok === 1 ? "" : "s"} (headlines / status)`,
      });
    } else {
      logs.push({
        sourceId,
        status: "blocked",
        detail: cur.details[0] ?? "Failed",
      });
    }
  }

  const seen = new Set<string>();
  const uniqueHeadlines = headlines.filter((h) => {
    if (seen.has(h.url)) return false;
    seen.add(h.url);
    return true;
  });

  return { headlines: uniqueHeadlines, readings, territories, wikiRows, discoveredMovies, logs };
}
