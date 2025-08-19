const { fetchPollutionData } = require('../services/pollutionClient');
const { enrichWithWiki } = require('../services/wikiClient');
const { normalizeRecord, isPlausibleCityLike } = require('../utils/cityUtils');

/**
 * Controller: GET /cities
 * Query:
 *   - country (required, ISO2 like "PL")
 *   - page (default 1)
 *   - limit (default 10, max 100)
 */
async function getCities(req, res, next) {
  try {
    const countryQ = String(req.query.country || '').trim();
    if (!countryQ) {
      const err = new Error('Query parameter "country" is required (e.g., ?country=PL)');
      err.status = 400;
      throw err;
    }

    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 10)));

    // 1) fetch (all pages) from mock API for this country (cached per country)
    const raw = await fetchPollutionData({ country: countryQ });

    // 2) normalize + drop nulls
    const normalized = raw.map(rec => normalizeRecord(rec, countryQ)).filter(Boolean);

    // 3) filter plausible cities (cheap heuristics)
    const plausible = normalized.filter(isPlausibleCityLike);

    // 4) de-duplicate by (name,country) after normalization
    const seen = new Set();
    const deduped = [];
    for (const r of plausible) {
      const key = `${r.name.toLowerCase()}::${r.country.toLowerCase()}`;
      if (!seen.has(key)) {
        seen.add(key);
        deduped.push(r);
      }
    }

    // 5) sort by pollution desc
    deduped.sort((a, b) => b.pollution - a.pollution);

    // 6) paginate the slice we intend to enrich, then enrich
    const total = deduped.length;
    const start = (page - 1) * limit;
    const slice = deduped.slice(start, start + limit);
    const enriched = await enrichWithWiki(slice);

    res.json({
      page,
      limit,
      total,
      cities: enriched.map(c => ({
        name: c.name,
        country: c.country,
        pollution: c.pollution,
        description: c.description || null
      }))
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { getCities };
