-- Adds billing_cycle to user_profiles so plan-cap enforcement can grant
-- the annual-billing bonus (one extra brokerage account included free
-- for Pro annual subscribers). See api/_lib/planCap.js.

ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS billing_cycle text
  CHECK (billing_cycle IN ('monthly', 'annual'))
  DEFAULT 'monthly';

-- Backfill: any user with an existing subscription that was set up
-- before this column existed gets 'monthly'. The next webhook event
-- from Stripe (or the next subscription update) will overwrite with
-- the actual cycle from the Stripe metadata.
UPDATE public.user_profiles
SET billing_cycle = 'monthly'
WHERE billing_cycle IS NULL;
