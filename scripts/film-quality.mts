/**
 * Shared clean-up rules for film rows before they reach any public page.
 * - Never print the placeholder "Indian" as a language.
 * - Never print the scraper's "Automatically discovered from Sacnilk…" placeholder synopsis.
 * - Flag near-zero films (₹0.0 Cr style rows) so pages can be noindexed and kept out of hubs.
 */

const INDUSTRY_LANGUAGE: Record<string, string> = {
  bollywood: "Hindi",
  kollywood: "Tamil",
  tollywood: "Telugu",
  mollywood: "Malayalam",
  sandalwood: "Kannada",
  hollywood: "English",
};

const REAL_LANGUAGES = new Set([
  "hindi", "tamil", "telugu", "malayalam", "kannada", "english", "marathi", "bengali", "punjabi", "gujarati", "odia", "assamese", "bhojpuri",
  "nepali", "urdu", "tulu", "konkani", "sanskrit", "japanese", "korean", "chinese", "spanish", "french",
]);

/** Real language for a film, or "" when unknown. */
export function cleanLanguage(language: string | undefined | null, industry?: string | null): string {
  const lang = String(language ?? "").trim();
  if (lang && REAL_LANGUAGES.has(lang.toLowerCase())) return lang;
  const key = `${lang} ${industry ?? ""}`.toLowerCase();
  for (const [needle, value] of Object.entries(INDUSTRY_LANGUAGE)) {
    if (key.includes(needle)) return value;
  }
  return "";
}

/** Industry label, or "" when it is only the "Indian" placeholder. */
export function cleanIndustry(industry: string | undefined | null): string {
  const value = String(industry ?? "").trim();
  if (!value || /^indian$/i.test(value)) return "";
  return value;
}

export function isPlaceholderSynopsis(synopsis: string | undefined | null): boolean {
  return /automatically discovered/i.test(String(synopsis ?? ""));
}

export function cleanSynopsis(synopsis: string | undefined | null): string {
  return isPlaceholderSynopsis(synopsis) ? "" : String(synopsis ?? "").trim();
}

/** Films with almost no data: under ₹0.5 Cr India nett and worldwide. */
export function isThinFilm(film: { indiaNet?: number | null; worldwide?: number | null }): boolean {
  return (film.indiaNet ?? 0) < 0.5 && (film.worldwide ?? 0) < 0.5;
}

export function cleanFilm<T extends { language?: string; industry?: string; synopsis?: string }>(film: T): T {
  return {
    ...film,
    language: cleanLanguage(film.language, film.industry),
    industry: cleanIndustry(film.industry),
    synopsis: cleanSynopsis(film.synopsis),
  };
}

/** Join display parts, dropping blanks, so we never print "Indian · Indian" or " ·  · ". */
export function joinParts(parts: (string | null | undefined)[], sep = " · "): string {
  return parts.map((p) => String(p ?? "").trim()).filter(Boolean).join(sep);
}
