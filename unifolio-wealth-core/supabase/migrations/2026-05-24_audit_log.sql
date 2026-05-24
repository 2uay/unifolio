-- The audit_log table is referenced by api/audit/write.js and several
-- other places (Plaid webhook handler, deletion flows, MFA flows) but
-- the table was never created in any prior migration. Result: every
-- audit write 500s with "Could not find the table 'public.audit_log'
-- in the schema cache" (seen in Vercel logs).
--
-- This is an append-only event log. Service-role writes (the API
-- functions use the service key); users can read their own rows only.

CREATE TABLE IF NOT EXISTS public.audit_log (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_type   text NOT NULL,
  actor        text NOT NULL DEFAULT 'self', -- 'self' | 'system' | 'admin'
  metadata     jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip           text,
  user_agent   text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS audit_log_user_created_idx
  ON public.audit_log (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS audit_log_event_type_idx
  ON public.audit_log (event_type);

-- Row-Level Security: users can only SELECT their own audit rows. All
-- writes come from API functions using the service-role key, which
-- bypasses RLS — so we don't need an INSERT policy for end users.
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "users read own audit" ON public.audit_log;
CREATE POLICY "users read own audit" ON public.audit_log
  FOR SELECT
  USING (auth.uid() = user_id);

-- Service role (backend functions) bypasses RLS automatically; no
-- additional INSERT/UPDATE/DELETE policies needed.
