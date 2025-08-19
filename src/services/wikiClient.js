// const axios = require('axios');
// const pLimit = require('p-limit');
// const { getCache } = require('../utils/cache');

// const WIKI_BASE = 'https://en.wikipedia.org/api/rest_v1/page/summary';
// const TTL = Number(process.env.WIKI_TTL_MS || 24 * 60 * 60 * 1000); // 24h
// const CONCURRENCY = Math.max(1, Number(process.env.WIKI_CONCURRENCY || 5));

// const cache = getCache('wiki');
// const limit = pLimit(CONCURRENCY);

// async function getWikiSummary(title) {
//   const key = `summary:${title.toLowerCase()}`;
//   const cached = cache.get(key);
//   if (cached) return cached;

//   try {
//     const url = `${WIKI_BASE}/${encodeURIComponent(title)}?redirect=true`;
//     const { data } = await axios.get(url, {
//       headers: { 'User-Agent': 'be-task/1.0 (cities enrichment)' },
//       timeout: 10000
//     });

//     const summary = {
//       description: data?.extract || '',
//       type: data?.type || '',
//       normalizedTitle: data?.title || title,
//       descriptionTag: (data?.description || '').toLowerCase()
//     };

//     cache.set(key, summary, TTL);
//     return summary;
//   } catch {
//     const summary = { description: '', type: '', normalizedTitle: title, descriptionTag: '' };
//     cache.set(key, summary, TTL / 4);
//     return summary;
//   }
// }

// async function enrichWithWiki(arr) {
//   return Promise.all(
//     arr.map((item) =>
//       limit(async () => {
//         // "City, Country" reduces disambiguation errors
//         const query = `${item.name}, ${item.country}`;
//         const sum = await getWikiSummary(query);
//         return { ...item, description: sum.description || null };
//       })
//     )
//   );
// }

// module.exports = { enrichWithWiki, getWikiSummary };

// src/services/wiki.js
const axios = require('axios');
const pLimit = require('p-limit');
const { getCache } = require('../utils/cache');

const WIKI_BASE = 'https://en.wikipedia.org/api/rest_v1/page/summary';
const TTL = Number(process.env.WIKI_TTL_MS || 24 * 60 * 60 * 1000); // 24h
const CONCURRENCY = Math.max(1, Number(process.env.WIKI_CONCURRENCY || 5));

const cache = getCache('wiki');
const limit = pLimit(CONCURRENCY);

// ---- helpers ---------------------------------------------------------------

/**
 * Fold diacritics to ASCII, collapse whitespace, and title-case words.
 * "Wãrsaw" -> "Warsaw", "Kráków" -> "Krakow", "Gdańsk" -> "Gdansk"
 */
function foldToAscii(s = '') {
  const ascii = s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // strip combining marks
    .replace(/[’'`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
  return ascii
    .split(' ')
    .map(w => (w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w))
    .join(' ');
}

/**
 * Expand ISO-3166 alpha-2 region code to English name, e.g. "PL" -> "Poland".
 * If already a name (length > 3), return as-is but normalized.
 */
function countryName(country) {
  if (!country) return '';
  const c = String(country).trim();
  try {
    if (c.length <= 3) {
      const dn = new Intl.DisplayNames(['en'], { type: 'region' });
      const name = dn.of(c.toUpperCase());
      return name ? foldToAscii(name) : foldToAscii(c);
    }
    return foldToAscii(c);
  } catch {
    return foldToAscii(c);
  }
}

/**
 * Build a list of plausible Wikipedia titles to try.
 * Order matters: we go from most specific to least specific.
 */
function candidateTitles(cityRaw, countryRaw) {
  const city = foldToAscii(cityRaw);
  const countryFull = countryName(countryRaw);

  const candidates = new Set();

  // Most specific – "City, Country"
  if (city && countryFull) candidates.add(`${city}, ${countryFull}`);

  // Try just the city
  if (city) candidates.add(city);

  // Also try raw (non-folded) variants if different
  if (cityRaw && foldToAscii(cityRaw) !== city) {
    if (countryFull) candidates.add(`${cityRaw}, ${countryFull}`);
    candidates.add(cityRaw);
  }

  // Special-case: sometimes the English page is "City, Country" (rare) or "City, Country code"
  const cc = String(countryRaw || '').toUpperCase();
  if (city && /^[A-Z]{2}$/.test(cc)) candidates.add(`${city}, ${cc}`);

  // Return as array
  return Array.from(candidates);
}

function cacheKeyFor(title) {
  return `summary:${title.toLowerCase()}`;
}

// ---- core fetcher ----------------------------------------------------------

async function fetchSummaryOnce(title) {
  const url = `${WIKI_BASE}/${encodeURIComponent(title)}?redirect=true`;
  try {
    const { data } = await axios.get(url, {
      headers: {
        'User-Agent': 'be-task/1.0 (cities enrichment)',
        'Accept-Language': 'en' // force English
      },
      timeout: 10000
    });

    // Some responses are disambiguation pages with no useful extract.
    const extract = (data && data.extract) || '';
    const type = data?.type || '';
    const normalizedTitle = data?.title || title;
    const descriptionTag = (data?.description || '').toLowerCase();

    return {
      ok: Boolean(extract && type !== 'disambiguation'),
      summary: {
        description: extract,
        type,
        normalizedTitle,
        descriptionTag
      }
    };
  } catch {
    return { ok: false, summary: null };
  }
}

/**
 * Try multiple title candidates, using cache per candidate.
 */
async function getWikiSummary(city, country) {
  const tries = candidateTitles(city, country);

  // Check cache across all candidates first
  for (const t of tries) {
    const cached = cache.get(cacheKeyFor(t));
    if (cached && cached.description) return cached;
  }

  // Fetch in order until one succeeds with a real extract
  for (const t of tries) {
    const key = cacheKeyFor(t);
    const cached = cache.get(key);
    if (cached) {
      // already have a (possibly empty) cached attempt; skip network
      if (cached.description) return cached;
      continue;
    }

    const { ok, summary } = await fetchSummaryOnce(t);
    if (summary) cache.set(key, summary, ok ? TTL : Math.floor(TTL / 4));

    if (ok && summary.description) {
      return summary;
    }
  }

  // Last resort: store a minimal negative cache on the PRIMARY candidate
  const empty = { description: '', type: '', normalizedTitle: tries[0] || city, descriptionTag: '' };
  cache.set(cacheKeyFor(tries[0] || city), empty, Math.floor(TTL / 4));
  return empty;
}

// ---- public API ------------------------------------------------------------

async function enrichWithWiki(arr) {
  return Promise.all(
    arr.map(item =>
      limit(async () => {
        const sum = await getWikiSummary(item.name, item.country);
        return { ...item, description: sum.description || null };
      })
    )
  );
}

module.exports = { enrichWithWiki, getWikiSummary };

