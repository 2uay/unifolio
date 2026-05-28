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

// Origins allowed when APP_ORIGIN env var is not set.
// Covers the production domain and local dev — never a wildcard.
const SAFE_ORIGINS = ['https://unifolio.app', 'http://localhost:5173', 'http://localhost:5174'];

function allowedOrigin(req) {
  const appOrigin = process.env.APP_ORIGIN;
  if (appOrigin) return appOrigin;
  const reqOrigin = req?.headers?.origin;
  return SAFE_ORIGINS.includes(reqOrigin) ? reqOrigin : SAFE_ORIGINS[1];
}

export function cors(res, req) {
  res.setHeader('Access-Control-Allow-Origin', allowedOrigin(req));
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
}
