(function () {
  const catalog = window.IBO_CATALOG;
  if (!catalog) {
    document.getElementById("updated-line").textContent = "Catalogue failed to load.";
    return;
  }

  const films = catalog.films.map((f) => ({ ...f }));
  const logs = [];

  const IST = "Asia/Kolkata";

  // Never show the "Indian" placeholder as a language or the scraper's placeholder synopsis.
  function cleanLang(value) {
    const v = String(value || "").trim();
    return /^indian$/i.test(v) ? "" : v;
  }
  function cleanSynopsis(value) {
    const v = String(value || "").trim();
    return /automatically discovered/i.test(v) ? "" : v;
  }

  function deskDate(d = new Date()) {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: IST,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(d);
  }

  function deskLong(iso) {
    const d = new Date(`${iso}T12:00:00+05:30`);
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: IST,
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(d);
  }

  function dayNumber(releaseDate) {
    const a = Date.parse(`${releaseDate}T12:00:00+05:30`);
    const b = Date.parse(`${deskDate()}T12:00:00+05:30`);
    return Math.max(1, Math.floor((b - a) / 86400000) + 1);
  }

  function formatReleaseDate(iso) {
    if (!iso) return "—";
    const date = new Date(`${iso}T12:00:00+05:30`);
    if (Number.isNaN(date.getTime())) return "—";
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: IST,
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(date);
  }

  function formatCr(value) {
    if (value == null || Number.isNaN(value)) return "—";
    const abs = Math.abs(value);
    const formatted = abs.toLocaleString("en-IN", {
      minimumFractionDigits: abs >= 100 ? 1 : 2,
      maximumFractionDigits: abs >= 100 ? 1 : 2,
    });
    return `₹${formatted} Cr`;
  }

  function formatCrCompact(value) {
    if (value == null || Number.isNaN(value)) return "—";
    const abs = Math.abs(value);
    if (abs >= 100) {
      return `₹${abs.toLocaleString("en-IN", { maximumFractionDigits: 0 })} Cr`;
    }
    return `₹${abs.toLocaleString("en-IN", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} Cr`;
  }

  function formatDelta(value) {
    if (value == null || Number.isNaN(value) || Math.abs(value) < 0.05) return null;
    const sign = value > 0 ? "+" : "−";
    const abs = Math.abs(value);
    const formatted = abs.toLocaleString("en-IN", {
      minimumFractionDigits: abs >= 10 ? 1 : 2,
      maximumFractionDigits: abs >= 10 ? 1 : 2,
    });
    return `${sign}₹${formatted} Cr`;
  }

  function formatRating(value) {
    return value == null || Number.isNaN(value) ? "Not available" : `${Number(value).toFixed(1)} / 10`;
  }

  function computeDayMilestones(days) {
    const sorted = [...days].sort((a, b) => a.dayNumber - b.dayNumber);
    const day1 = sorted.find((d) => d.dayNumber === 1);
    const weekendDays = sorted.filter((d) => d.dayNumber >= 1 && d.dayNumber <= 3);
    const weekendNet =
      weekendDays.length >= 1 ? weekendDays.reduce((sum, d) => sum + (d.indiaNet || 0), 0) : null;
    const week1Days = sorted.filter((d) => d.dayNumber >= 1 && d.dayNumber <= 7);
    const week1Net =
      week1Days.length >= 1 ? week1Days.reduce((sum, d) => sum + (d.indiaNet || 0), 0) : null;
    const highestDay = sorted.length
      ? sorted.reduce((max, d) => ((d.indiaNet || 0) > (max.indiaNet || 0) ? d : max), sorted[0])
      : null;
    const latestDay = sorted.length ? sorted[sorted.length - 1] : null;

    return { day1, weekendNet, week1Net, highestDay, latestDay };
  }

  function filmHref(movie) {
    return `/movies/${movie.slug}/`;
  }

  function parseCr(raw) {
    if (!raw) return null;
    const cleaned = String(raw).replace(/,/g, "").replace(/[^\d.]/g, "");
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }

  function foldTitle(s) {
    return s
      .toLowerCase()
      .replace(/[:'’.]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function matchMovie(title) {
    const f = foldTitle(title);
    let best = null;
    for (const m of films) {
      const mf = foldTitle(m.title);
      if (mf === f) return m;
      if (mf.length > 2 && (f.includes(mf) || (mf.length >= 8 && mf.includes(f)))) {
        if (!best || mf.length > foldTitle(best.title).length) best = m;
      }
    }
    return best;
  }

  function wikiAmountToCr(raw) {
    const range = raw.match(/([\d,.]+)\s*[–-]\s*([\d,.]+)/);
    if (range) {
      const a = parseCr(range[1]);
      const b = parseCr(range[2]);
      if (a != null && b != null) return Math.round(((a + b) / 2) * 100) / 100;
    }
    return parseCr(raw);
  }

  async function fetchWithTimeout(url, timeoutMs = 12000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res;
    } finally {
      clearTimeout(timer);
    }
  }

  async function scrapeWikipedia() {
    const url =
      "https://en.wikipedia.org/w/api.php?action=parse&page=List_of_Indian_films_of_2026&prop=wikitext&format=json&formatversion=2&origin=*";
    const res = await fetchWithTimeout(url);
    const json = await res.json();
    const wikitext = json.parse?.wikitext ?? "";
    const chunks = wikitext.split(/\n\|-/).slice(1);
    let matched = 0;
    for (const chunk of chunks) {
      if (!chunk.includes("[[") || !/INR\|/.test(chunk)) continue;
      const titleMatch = chunk.match(/'{2,3}\[\[([^\]]+)\]\]'{2,3}/);
      if (!titleMatch) continue;
      const title = titleMatch[1].split("|").pop() ?? titleMatch[1];
      const movie = matchMovie(title);
      if (!movie) continue;
      const amount = (chunk.match(/INR\|([^}]+)/) ?? [])[1]?.trim() ?? "";
      const ww = wikiAmountToCr(amount);
      const showing = /#b6fcb6|currently showing/i.test(chunk);
      if (ww != null && ww > (movie.worldwide || 0)) {
        movie.worldwide = ww;
        movie.liveWiki = true;
        matched += 1;
      }
      if (showing && movie.status === "closed") movie.status = "playing";
    }
    logs.push(`wikipedia overlay: ${matched} titles`);
  }

  function boardStampLocal() {
    if (!catalog.generatedAt) return "";
    try {
      return new Date(catalog.generatedAt).toLocaleString(undefined, {
        weekday: "short",
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return catalog.generatedAt;
    }
  }

  function boardStampIst() {
    if (!catalog.generatedAt) return "";
    try {
      return new Date(catalog.generatedAt).toLocaleString("en-GB", {
        timeZone: IST,
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return catalog.generatedAt;
    }
  }

  function ingestSummary() {
    const rows = catalog.logs || [];
    if (!rows.length) return "Seed catalogue only.";
    const ok = rows.filter((l) => l.status === "ok").map((l) => l.sourceId);
    const blocked = rows.filter((l) => l.status !== "ok").map((l) => l.sourceId);
    const unique = (xs) => [...new Set(xs)];
    const parts = [];
    if (ok.length) parts.push(`trade ok: ${unique(ok).join(", ")}`);
    if (blocked.length) parts.push(`missed: ${unique(blocked).join(", ")}`);
    return parts.join(" · ") || "Publish finished.";
  }

  function renderUpdated() {
    const local = boardStampLocal();
    const ist = boardStampIst();
    const compared = catalog.comparedTo ? ` · vs ${catalog.comparedTo}` : "";
    document.getElementById("updated-line").textContent = local
      ? `Last updated ${local} (your time) · ${ist} IST${compared}`
      : "Board timestamp unavailable";
  }

  function clip(text, max) {
    const t = String(text || "").replace(/\s+/g, " ").trim();
    if (!t) return "";
    if (t.length <= max) return t;
    const cut = t.slice(0, max);
    const sp = cut.lastIndexOf(" ");
    return `${(sp > 40 ? cut.slice(0, sp) : cut).trim()}…`;
  }

  const SLOT_LABEL = {
    morning: "7:00 IST · Last day",
    midday: "13:00 IST · Occupancy and bookings",
    evening: "20:00 IST · Collections so far",
  };

  function briefBodyHtml(body) {
    return String(body || "")
      .split(/\n\n+/)
      .map((block) => block.trim())
      .filter(Boolean)
      .map((block) => {
        if (/^##\s+/.test(block) && !block.includes("\n")) return `<h2>${esc(block.replace(/^##\s+/, ""))}</h2>`;
        const lines = block.split("\n").map((line) => line.trim()).filter(Boolean);
        if (lines.length >= 2 && lines.every((line) => line.startsWith("|"))) {
          const rows = lines.filter((line) => !/^\|[\s|:-]+\|$/.test(line));
          const cells = (line) => line.replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim());
          const head = cells(rows[0] || "");
          const bodyRows = rows.slice(1);
          return `<div style="overflow-x:auto"><table><thead><tr>${head.map((cell) => `<th>${esc(cell)}</th>`).join("")}</tr></thead><tbody>${bodyRows
            .map((row) => `<tr>${cells(row).map((cell) => `<td>${esc(cell)}</td>`).join("")}</tr>`)
            .join("")}</tbody></table></div>`;
        }
        if (lines.every((line) => line.startsWith("- "))) {
          return `<ul>${lines.map((line) => `<li>${esc(line.slice(2))}</li>`).join("")}</ul>`;
        }
        return `<p>${esc(block)}</p>`;
      })
      .join("");
  }

  function renderBrief(brief) {
    const section = document.getElementById("desk-reports");
    if (!section || !brief?.headline) return;
    const editions = Array.isArray(brief.editions) ? brief.editions.filter((edition) => edition?.slot && edition.headline) : [];
    if (!editions.length) return;
    const bySlot = new Map(editions.map((edition) => [edition.slot, edition]));
    const cards = ["morning", "midday", "evening"].map((slot) => {
      const edition = bySlot.get(slot);
      if (!edition) {
        return `<article class="desk-report desk-report-pending" id="desk-report-${slot}"><p class="kicker">${esc(SLOT_LABEL[slot])}</p><p>This report publishes at ${esc(SLOT_LABEL[slot].split("·")[0].trim())}.</p></article>`;
      }
      const href = `/briefs/${edition.briefDate}/${edition.slot}/`;
      return `<article class="desk-report" id="desk-report-${esc(slot)}"><p class="kicker">${esc(SLOT_LABEL[slot])}</p><h3><a href="${href}">${esc(edition.headline)}</a></h3><p class="brief-lede">${esc(edition.lede || "")}</p><div class="brief-body seo-prose">${briefBodyHtml(edition.body)}</div><p class="seo-back"><a href="${href}">Open this report</a></p></article>`;
    });
    section.innerHTML = `<p class="kicker">Today's reports</p><h2>Desk reports · ${esc(brief.briefDate || "")}</h2><p class="page-sub">Three reports each day: 7:00 IST on the closed previous day, 13:00 IST on shows, occupancy and bookings, and 20:00 IST on the day's collections.</p><div class="desk-report-grid">${cards.join("")}</div>`;
    section.hidden = false;
  }

  async function loadBrief() {
    let brief = catalog.morningBrief || null;
    try {
      const res = await fetch(`./morning-brief.json?v=${Date.now()}`, { cache: "no-store" });
      if (res.ok) {
        const remote = await res.json();
        if (remote?.headline) brief = remote;
      }
    } catch {
      /* keep the reports already in the page */
    }
    renderBrief(brief);
  }

  function renderFilmDetail(movie) {
    const modal = document.getElementById("film-modal");
    const detail = document.getElementById("film-detail");
    if (!modal || !detail || !movie) return;

    const days = Array.isArray(movie.dayWise)
      ? [...movie.dayWise].sort((a, b) => a.dayNumber - b.dayNumber)
      : [];
    const milestones = computeDayMilestones(days);
    const milestoneHtml = days.length
      ? `<div class="day-milestones">
          <div class="milestone-card">
            <span class="m-label">Opening Day (Day 1)</span>
            <strong class="m-val">${esc(formatCr(milestones.day1?.indiaNet))}</strong>
            <span class="m-sub">India nett</span>
          </div>
          <div class="milestone-card">
            <span class="m-label">Opening Weekend</span>
            <strong class="m-val">${esc(formatCr(milestones.weekendNet))}</strong>
            <span class="m-sub">Days 1–3 nett</span>
          </div>
          <div class="milestone-card">
            <span class="m-label">Week 1 Total</span>
            <strong class="m-val">${esc(formatCr(milestones.week1Net))}</strong>
            <span class="m-sub">Days 1–7 nett</span>
          </div>
          <div class="milestone-card">
            <span class="m-label">Highest Single Day</span>
            <strong class="m-val">${esc(formatCr(milestones.highestDay?.indiaNet))}</strong>
            <span class="m-sub">${milestones.highestDay ? `Day ${milestones.highestDay.dayNumber}` : "—"}</span>
          </div>
        </div>`
      : "";

    const dayRows = days
      .map(
        (day) => `<tr class="${day.dayNumber === 1 ? "day-one" : ""}">
          <td>${day.dayNumber === 1 ? "<strong>Day 1 (Opening)</strong>" : `Day ${esc(day.dayNumber)}`}<small>${esc(formatReleaseDate(day.reportDate))}</small></td>
          <td class="num">${esc(formatCr(day.indiaNet))}</td>
          <td class="num strong">${esc(formatCr(day.worldwide))}</td>
          <td class="num">${esc(day.occupancy == null ? "—" : `${day.occupancy.toFixed(1)}%`)}</td>
          <td class="num ${day.netChangePct != null && day.netChangePct < 0 ? "loss" : "gain"}">${esc(day.netChangePct == null ? "—" : `${day.netChangePct >= 0 ? "+" : ""}${day.netChangePct.toFixed(1)}%`)}</td>
        </tr>`,
      )
      .join("");
    const dayBlock = days.length
      ? `<div class="film-detail-days">
          <h3>Day-by-day box office collection</h3>
          <p>Reported India nett and worldwide gross for each available theatrical day.</p>
          ${milestoneHtml}
          <div style="overflow-x:auto">
            <table>
              <thead>
                <tr>
                  <th>Day</th>
                  <th class="num">India net</th>
                  <th class="num">Worldwide</th>
                  <th class="num">Occupancy</th>
                  <th class="num">Change</th>
                </tr>
              </thead>
              <tbody>${dayRows}</tbody>
            </table>
          </div>
        </div>`
      : `<div class="film-detail-days">
          <h3>Day-by-day box office collection</h3>
          <div class="film-detail-empty">No day-wise figures are available for this film yet.</div>
        </div>`;

    detail.innerHTML = `
      <div class="film-detail">
        <div class="film-detail-hero">
          <img class="film-detail-poster" src="${esc(posterSrc(movie))}" alt="${esc(movie.title)} movie poster" onerror="this.onerror=null;this.src='${esc(posterFallback(movie))}'" />
          <div>
            <p class="kicker">${esc([cleanLang(movie.language), movie.industry === "Indian" ? "" : movie.industry, movie.status].filter(Boolean).join(" · "))}</p>
            <h2 id="film-detail-title">${esc(movie.title)}</h2>
            <p class="film-detail-meta">${esc(movie.director)} · Released ${esc(formatReleaseDate(movie.releaseDate))}${movie.runtimeMin ? ` · ${esc(movie.runtimeMin)} min` : ""}</p>
            <p class="film-detail-cast"><strong>Cast</strong><br />${esc(movie.starring)}</p>
            ${cleanSynopsis(movie.synopsis) ? `<p class="film-detail-description">${esc(cleanSynopsis(movie.synopsis))}</p>` : ""}
          </div>
        </div>
        <dl class="film-detail-stats">
          <div><dt>India net</dt><dd>${esc(formatCr(movie.indiaNet))}</dd></div>
          <div><dt>Worldwide</dt><dd>${esc(formatCr(movie.worldwide))}</dd></div>
          <div><dt>Latest day</dt><dd>${esc(formatCr(movie.lastDayNet))}</dd></div>
          <div><dt>Film rating</dt><dd>${esc(formatRating(movie.rating))}</dd></div>
          <div><dt>Box office verdict</dt><dd>${esc(movie.verdict)}</dd></div>
          <div><dt>Budget</dt><dd>${movie.budgetCr == null ? "—" : esc(formatCr(movie.budgetCr))}</dd></div>
        </dl>
        ${dayBlock}
      </div>`;
  }

  function closeFilmDetail() {
    const modal = document.getElementById("film-modal");
    if (modal && typeof modal.close === "function" && modal.open) modal.close();
    else if (modal) modal.removeAttribute("open");
    if (location.hash.startsWith("#film-")) {
      history.replaceState(null, "", `${location.pathname}${location.search}`);
    }
  }

  function openFilmDetail(movie) {
    const modal = document.getElementById("film-modal");
    if (!modal || !movie) return;
    renderFilmDetail(movie);
    if (typeof modal.showModal === "function" && !modal.open) modal.showModal();
    else modal.setAttribute("open", "");
    history.replaceState(null, "", `#film-${movie.slug}`);
  }

  function routeHash() {
    if (location.hash.startsWith("#film-")) {
      const slug = decodeURIComponent(location.hash.slice("#film-".length));
      const movie = films.find((item) => item.slug === slug);
      if (movie) openFilmDetail(movie);
      return;
    }
    const modal = document.getElementById("film-modal");
    if (modal && modal.open) modal.close();
  }

  function wireFilmDetails() {
    const modal = document.getElementById("film-modal");
    if (!modal) return;
    // Hash URLs remain a UX fallback; primary links navigate to /movies/<slug>/.
    document.addEventListener("click", (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const link = target.closest('a[href^="#film-"]');
      if (!link) return;
      const slug = decodeURIComponent(link.getAttribute("href").slice("#film-".length));
      const movie = films.find((item) => item.slug === slug);
      if (!movie) return;
      event.preventDefault();
      openFilmDetail(movie);
    });
    modal.addEventListener("close", closeFilmDetail);
    modal.addEventListener("click", (event) => {
      if (event.target === modal) closeFilmDetail();
    });
    window.addEventListener("hashchange", routeHash);
  }

  function render() {
    renderUpdated();

    const momentumRanked = [...films]
      .filter((m) => (m.status === "playing" || m.status === "late") && m.lastDayNet > 0)
      .sort((a, b) => (b.lastDayNet || 0) - (a.lastDayNet || 0));
    const momentumIds = new Set(momentumRanked.map((m) => m.id));
    const playing = films.filter((m) => m.status === "playing");
    const late = films.filter((m) => m.status === "late" && !momentumIds.has(m.id));
    const now = [...momentumRanked, ...playing.filter((m) => !momentumIds.has(m.id))];
    const ranked = [...films].sort((a, b) => b.worldwide - a.worldwide);

    // Put current daily momentum ahead of lifetime totals on the weekly board.
    const weekPool = films.filter((m) => m.status === "playing" || m.status === "late");
    const weekRanked = [...weekPool].sort(
      (a, b) => (b.lastDayNet || 0) - (a.lastDayNet || 0) || (b.worldwide || 0) - (a.worldwide || 0),
    );
    const weekBoard = document.getElementById("week-board");
    weekBoard.innerHTML =
      weekRanked
        .slice(0, 5)
        .map(
          (m, i) => `<li>
            <a class="week-link" href="${esc(filmHref(m))}" aria-label="Open details for ${esc(m.title)}">
              <span class="week-rank">${i + 1}</span>
              <span class="week-title">${esc(m.title)}</span>
              <span class="week-gross">
                <strong>${esc(formatCrCompact(m.worldwide))}</strong>
                <em>WW</em>
                <span>${esc(formatCrCompact(m.indiaNet))} net</span>
              </span>
            </a>
          </li>`,
        )
        .join("") || `<li class="week-empty">No theatrical titles on the board.</li>`;

    document.getElementById("now-grid").innerHTML = now.map(card).join("") || empty("No live titles.");
    document.getElementById("late-grid").innerHTML = late.map(card).join("") || empty("No late-run titles.");
    document.getElementById("rank-body").innerHTML = ranked
      .map(
        (m, i) => `<tr class="${m.status === "playing" ? "live" : ""}">
        <td class="rank">${i + 1}</td>
        <td class="title-cell">
          <a href="${esc(filmHref(m))}" aria-label="Open details for ${esc(m.title)}">
            <img class="poster-thumb" src="${esc(posterSrc(m))}" alt="${esc(m.title)} box office poster" loading="lazy" onerror="this.onerror=null;this.src='${esc(posterFallback(m))}'" />
            <span>${esc(m.title)}${m.status === "playing" ? '<span class="pill">Playing</span>' : ""}</span>
          </a>
        </td>
        <td>${esc(cleanLang(m.language) || "—")}</td>
        <td>${esc(formatReleaseDate(m.releaseDate))}</td>
        <td class="num">${esc(formatCr(m.indiaNet))}${deltaHtml(m.deltaNet)}</td>
        <td class="num strong">${esc(formatCr(m.worldwide))}${deltaHtml(m.deltaWw)}</td>
      </tr>`,
      )
      .join("");

    renderStructuredData(ranked);
  }

  // Publishes the live board as schema.org entities so search engines can read
  // the rankings without executing the table markup.
  function renderStructuredData(ranked) {
    const site = "https://indian-boxoffice.com/";
    const people = (value) =>
      String(value || "")
        .split(",")
        .map((name) => name.trim())
        .filter((name) => name && name !== "—")
        .slice(0, 5)
        .map((name) => ({ "@type": "Person", name }));

    const payload = {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: "Indian box office collection rankings",
      description:
        "Indian theatrical releases ranked by worldwide gross, with India nett collection and release date.",
      numberOfItems: Math.min(ranked.length, 25),
      itemListOrder: "https://schema.org/ItemListOrderDescending",
      itemListElement: ranked.slice(0, 25).map((m, i) => {
        const directors = people(m.director);
        const actors = people(m.starring);
        return {
          "@type": "ListItem",
          position: i + 1,
          item: {
            "@type": "Movie",
            name: m.title,
            url: `${site}movies/${m.slug}/`,
            image: m.poster ? new URL(m.poster.replace(/^\.\//, ""), site).href : undefined,
            inLanguage: cleanLang(m.language) || undefined,
            datePublished: m.releaseDate,
            director: directors.length ? directors : undefined,
            actor: actors.length ? actors : undefined,
            countryOfOrigin: { "@type": "Country", name: "India" },
          },
        };
      }),
    };

    let tag = document.getElementById("ibo-board-schema");
    if (!tag) {
      tag = document.createElement("script");
      tag.type = "application/ld+json";
      tag.id = "ibo-board-schema";
      document.head.appendChild(tag);
    }
    tag.textContent = JSON.stringify(payload).replace(/</g, "\\u003c");
  }

  function deltaHtml(value) {
    const text = formatDelta(value);
    if (!text) return "";
    const cls = value >= 0 ? "gain" : "loss";
    return `<div class="delta ${cls}">${esc(text)}</div>`;
  }

  function stat(label, value) {
    return `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`;
  }

  function posterSrc(m) {
    if (m.poster) return m.poster;
    const key = m.posterKey || m.id;
    return `./posters/${key}.jpg`;
  }

  function posterFallback(m) {
    const key = m.posterKey || m.id;
    return `./posters/${key}.svg`;
  }

  function card(m) {
    const day = dayNumber(m.releaseDate);
    const img = posterSrc(m);
    const fallback = posterFallback(m);
    return `<a class="film-card-link" href="${esc(filmHref(m))}" aria-label="Open details for ${esc(m.title)}">
      <article class="card">
        <div class="poster-wrap">
          <img class="poster" src="${esc(img)}" alt="${esc(m.title)} poster" loading="lazy" onerror="this.onerror=null;this.src='${esc(fallback)}'" />
        </div>
        <div class="card-body">
          <p class="kicker">${esc([cleanLang(m.language), `Day ${day}`].filter(Boolean).join(" · "))}${m.status === "late" ? " · Late run" : ""}</p>
          <h3>${esc(m.title)}</h3>
          ${[m.director, m.starring].filter((v) => v && v !== "—").length ? `<p class="meta">${esc([m.director, m.starring].filter((v) => v && v !== "—").join(" · "))}</p>` : ""}
          ${cleanSynopsis(m.synopsis) ? `<p class="synopsis">${esc(cleanSynopsis(m.synopsis))}</p>` : ""}
          <dl>
            <div><dt>India net</dt><dd>${esc(formatCr(m.indiaNet))}${deltaHtml(m.deltaNet)}</dd></div>
            <div><dt>Worldwide</dt><dd>${esc(formatCr(m.worldwide))}${deltaHtml(m.deltaWw)}</dd></div>
          </dl>
        </div>
      </article>
    </a>`;
  }

  function empty(text) {
    return `<p class="meta">${esc(text)}</p>`;
  }

  function esc(value) {
    // Decode first so already-encoded titles (e.g. "A &amp; B") don't become "&amp;amp;".
    return String(value ?? "")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#039;/g, "'")
      .replace(/&apos;/gi, "'")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  async function overlayWiki() {
    logs.length = 0;
    try {
      await scrapeWikipedia();
    } catch (err) {
      logs.push(`wikipedia: blocked — ${err instanceof Error ? err.message : "failed"}`);
    }
    render();
  }

  loadBrief();
  wireFilmDetails();
  render();
  routeHash();
  overlayWiki();
})();
