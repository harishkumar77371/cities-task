const axios = require('axios');
const { getCache } = require('../utils/cache');

const AUTH_URL = process.env.AUTH_URL || 'https://be-recruitment-task.onrender.com/auth/login';
const POLLUTION_URL = process.env.POLLUTION_URL || 'https://be-recruitment-task.onrender.com/pollution';
const USERNAME = process.env.AUTH_USERNAME || 'testuser';
const PASSWORD = process.env.AUTH_PASSWORD || 'testpass';

const TOKEN_TTL_MS = Number(process.env.TOKEN_TTL_MS || 55 * 60 * 1000); // 55min
const POLLUTION_TTL_MS = Number(process.env.POLLUTION_TTL_MS || 5 * 60 * 1000); // 5min cache

const tokenCache = getCache('auth');
const pollutionCache = getCache('pollution');

async function login() {
  const cached = tokenCache.get('token');
  if (cached) return cached;

  const { data } = await axios.post(
    AUTH_URL,
    { username: USERNAME, password: PASSWORD },
    { timeout: 10000 }
  );

  // Assuming { token: '...' }
  const token = data?.token;
  if (!token) throw new Error('Auth: token missing in response');

  tokenCache.set('token', token, TOKEN_TTL_MS);
  return token;
}

/**
 * Fetch all pages of pollution results for a country, using the mock API.
 * Returns an array of raw records, e.g. [{ name, pollution }, ...]
 */
async function fetchPollutionData({ country }) {
  const cacheKey = `country:${country.toUpperCase()}`;
  const cached = pollutionCache.get(cacheKey);
  if (cached) return cached;

  const token = await login();
  console.log("token fetched:", token);
  // page through all results (limit 50 per call for speed)
  const limit = 50;
  let page = 1;
  let totalPages = 1;
  const aggregate = [];

  while (page <= totalPages) {
    const { data } = await axios.get(POLLUTION_URL, {
      headers: { Authorization: `Bearer ${token}` },
      params: { country, page, limit },
      timeout: 12000
    });

    const results = Array.isArray(data?.results) ? data.results : [];
    const meta = data?.meta || {};
    totalPages = Number(meta.totalPages || 1);

    aggregate.push(...results);
    page += 1;
  }

  pollutionCache.set(cacheKey, aggregate, POLLUTION_TTL_MS);
  return aggregate;
}

module.exports = { fetchPollutionData };
