// Heuristics tuned for the provided mock data.
// Keep displayed name as close as possible to original (with consistent spacing/case),
// but use a "key" version for dedupe tests.

const BAD_TOKENS = [
  '(area)', 'area',
  'station',
  'powerplant',
  'unknown'
];

const PAREN_RE = /\s*\([^)]*\)\s*/g; // remove parenthetical clutter like "(Area)"
const MULTISPACE_RE = /\s{2,}/g;
const INVALID_CHARS_RE = /[\d\/\\_|*+=@#%$^~`<>{}[\]]/; // digits & heavy punctuation -> suspicious

/**
 * Title-case words, but preserve diacritics (e.g., Gdańsk).
 */
function titleCase(s) {
  return s.replace(/\p{L}[\p{L}\p{M}]*/gu, (w) =>
    w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
  );
}

/**
 * Build a dedupe key that strips diacritics for stability.
 */
function toKey(s) {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')  // strip diacritics
    .toLowerCase()
    .trim();
}

/**
 * Normalize a single record from the mock API.
 * Returns { name, country, pollution } or null.
 */
function normalizeRecord(raw, countryFromQuery) {
  if (!raw || typeof raw.name !== 'string') return null;

  let name = raw.name.trim();

  // drop parenthetical junk e.g. "Warsaw (Area)"
  name = name.replace(PAREN_RE, ' ');

  // collapse spaces and tidy punctuation
  name = name.replace(MULTISPACE_RE, ' ').replace(/\s+,/g, ',').trim();

  // fix common weird capitalization
  name = titleCase(name);

  const pollution = Number(raw.pollution);
  if (!Number.isFinite(pollution)) return null;

  // Country comes from the request (API doesn’t include it in each record)
  const country = String(countryFromQuery || '').trim();
  if (!country) return null;

  return { name, country, pollution };
}

/**
 * Cheap plausibility check to filter non-cities / corrupted rows.
 */
function isPlausibleCityLike(rec) {
  if (!rec) return false;

  const name = rec.name.trim();
  const key = toKey(name);

  // reject if contains digits / invalid punctuation
  if (INVALID_CHARS_RE.test(name)) return false;

  // reject if blatantly marked as area/station/unknown/powerplant
  for (const bad of BAD_TOKENS) {
    if (key.includes(bad)) return false;
  }

  // very short / very long names are suspicious
  if (name.length < 2 || name.length > 64) return false;

  // reject if only one character or mostly non-letters
  const letterCount = (name.match(/\p{L}/gu) || []).length;
  if (letterCount < Math.ceil(name.length * 0.6)) return false;

  // allow “Łódź”, “Gdańsk”, “Kraków”, etc.
  return true;
}

module.exports = { normalizeRecord, isPlausibleCityLike, toKey, titleCase };
