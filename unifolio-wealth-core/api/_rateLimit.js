/**
 * In-memory per-IP burst rate limiter for Vercel serverless functions.
 *
 * State persists only within a single warm process — across cold starts the
 * counter resets. This throttles sustained bursts (the primary scraping pattern)
 * without a Redis dependency.
 *
 * Usage:
 *   import { checkRateLimit } from './_rateLimit.js';
 *   if (checkRateLimit(req, res)) return; // response already sent
 */

const RPM_LIMIT = parseInt(process.env.RATE_LIMIT_RPM, 10) || 120;

// ip -> { count: number, resetAt: number (ms epoch) }
const ipMap = new Map();

/**
 * Check the rate limit for the calling IP. If exceeded, writes a 429 response
 * and returns true (caller should return immediately). Otherwise updates the
 * counter and returns false.
 *
 * @param {import('http').IncomingMessage} req
 * @param {import('http').ServerResponse} res
 * @returns {boolean} true if rate-limited (response sent), false to proceed
 */
export function checkRateLimit(req, res) {
  const forwarded = req.headers['x-forwarded-for'];
  const ip =
    (typeof forwarded === 'string' ? forwarded.split(',')[0] : '').trim() ||
    req.socket?.remoteAddress ||
    'unknown';

  const now = Date.now();
  let entry = ipMap.get(ip);

  if (!entry || now > entry.resetAt) {
    ipMap.set(ip, { count: 1, resetAt: now + 60_000 });
    return false;
  }

  entry.count += 1;
  if (entry.count > RPM_LIMIT) {
    res.setHeader('Retry-After', '60');
    res.status(429).json({ error: 'Rate limit exceeded', retryAfter: 60 });
    return true;
  }

  return false;
}
