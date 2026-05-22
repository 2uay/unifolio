import { Configuration, PlaidApi, PlaidEnvironments } from 'plaid';
import { createClient } from '@supabase/supabase-js';

export function makePlaidClient() {
  return new PlaidApi(
    new Configuration({
      basePath: PlaidEnvironments[process.env.PLAID_ENV || 'sandbox'],
      baseOptions: {
        headers: {
          'PLAID-CLIENT-ID': process.env.PLAID_CLIENT_ID,
          'PLAID-SECRET': process.env.PLAID_SECRET,
        },
      },
    })
  );
}

export function makeServiceSupabase() {
  return createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_KEY
  );
}

// Verify the Bearer token and return the authenticated user, or null.
export async function getAuthUser(req) {
  const auth = req.headers.authorization;
  if (!auth?.startsWith('Bearer ')) return null;
  const token = auth.slice(7);
  const client = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_KEY
  );
  const { data, error } = await client.auth.getUser(token);
  if (error || !data?.user) return null;
  return data.user;
}

export function cors(res) {
  const origin = process.env.APP_ORIGIN || '*';
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
}

// ---------------------------------------------------------------------------
// Hardening helpers — shared by the api/ serverless functions.
//
// Goals: validate input cleanly, return consistent error responses with
// proper status codes, and never leak stack traces or secret values (access
// tokens, API keys, JWTs) to the client or the logs.
// ---------------------------------------------------------------------------

// Patterns of substrings that may indicate a secret leaked into a string.
const SECRET_KEY_PATTERN = /(access[_-]?token|secret|api[_-]?key|client[_-]?secret|authorization|bearer|password|service[_-]?key)/i;
// Plaid access tokens look like `access-sandbox-<uuid>` / `access-production-...`.
const PLAID_TOKEN_PATTERN = /access-(sandbox|development|production)-[a-z0-9-]+/gi;

// Redact anything that looks like a secret from an arbitrary value so it is
// safe to log. Returns a plain, bounded structure.
export function redactSecrets(value, depth = 0) {
  if (value == null) return value;
  if (typeof value === 'string') {
    return value.replace(PLAID_TOKEN_PATTERN, '[redacted]');
  }
  if (depth >= 4) return '[truncated]';
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((v) => redactSecrets(v, depth + 1));
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = SECRET_KEY_PATTERN.test(k) ? '[redacted]' : redactSecrets(v, depth + 1);
    }
    return out;
  }
  return value;
}

// Safe console logger — redacts secrets before they ever reach the log sink.
export function safeLog(tag, err) {
  const detail = err?.response?.data ?? err?.message ?? err;
  console.error(tag, redactSecrets(detail));
}

// Consistent JSON error response. `clientMessage` is a curated, generic string
// — never an upstream/exception message, so stack traces and secrets cannot
// leak. The full error is logged server-side (redacted) for diagnosis.
export function sendError(res, status, clientMessage, tag, err) {
  if (tag) safeLog(tag, err);
  if (res.headersSent) return undefined;
  return res.status(status).json({ error: clientMessage });
}

// Reject requests whose method is not in `allowed`. Returns true if it handled
// the request (caller should return immediately).
export function rejectBadMethod(req, res, allowed) {
  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return true;
  }
  if (!allowed.includes(req.method)) {
    res.setHeader('Allow', allowed.filter((m) => m !== 'OPTIONS').join(', '));
    res.status(405).json({ error: 'Method not allowed' });
    return true;
  }
  return false;
}

// Validate that `body` is a plain JSON object (rejects arrays, strings, etc).
export function isPlainObject(body) {
  return !!body && typeof body === 'object' && !Array.isArray(body);
}

// Validate a string field: present, a string, non-empty after trim, within
// `maxLen`. Returns the trimmed value or null.
export function readStringField(value, maxLen = 512) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLen) return null;
  return trimmed;
}
