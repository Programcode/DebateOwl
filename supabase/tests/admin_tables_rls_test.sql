BEGIN;
SELECT plan(5);

-- Returns how many rows a statement changed; a privilege or RLS rejection changes none.
CREATE FUNCTION pg_temp.rows_changed(statement text)
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE changed bigint;
BEGIN
  EXECUTE statement;
  GET DIAGNOSTICS changed = ROW_COUNT;
  RETURN changed;
EXCEPTION WHEN insufficient_privilege THEN
  RETURN 0;
END;
$$;

INSERT INTO auth.users (id) VALUES
  ('b1111111-1111-4111-8111-111111111111'),
  ('b2222222-2222-4222-8222-222222222222'),
  ('b3333333-3333-4333-8333-333333333333');
INSERT INTO public.user_roles (user_id, role) VALUES
  ('b1111111-1111-4111-8111-111111111111', 'user'),
  ('b2222222-2222-4222-8222-222222222222', 'admin');
INSERT INTO public.admin_grants (admin_user_id, target_user_id, grant_type, starts_at, ends_at, notes) VALUES
  ('b2222222-2222-4222-8222-222222222222', 'b1111111-1111-4111-8111-111111111111', 'pro', now(), now() + interval '30 days', 'pgtap grant');
INSERT INTO public.rate_limits (user_id, limit_type, limit_value) VALUES
  (NULL, 'pgtap_daily', 100),
  ('b1111111-1111-4111-8111-111111111111', 'pgtap_daily', 50),
  ('b3333333-3333-4333-8333-333333333333', 'pgtap_daily', 500);
INSERT INTO public.global_prompts (feature, prompt_text)
VALUES ('ask', 'pgtap prompt')
ON CONFLICT (feature) DO UPDATE SET prompt_text = EXCLUDED.prompt_text;

-- A regular user who is the target of an admin grant.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'b1111111-1111-4111-8111-111111111111', true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT is_empty(
  $$SELECT 1 FROM public.admin_grants$$,
  'a regular user cannot read the admin grant log, even grants made to them'
);
SELECT results_eq(
  $$SELECT user_id, limit_value FROM public.rate_limits
    WHERE limit_type = 'pgtap_daily' ORDER BY user_id NULLS FIRST$$,
  $$VALUES ('b1111111-1111-4111-8111-111111111111'::uuid, 50)$$,
  'a user reads their own limit, not the global one or other users'' limits'
);
SELECT throws_ok(
  $$SELECT * FROM public.get_active_rate_limits()$$,
  '42501',
  NULL,
  'a regular user cannot list every user''s rate limits'
);

-- Administrators read the grant log, but every admin write goes through the
-- admin Edge Function with the service role.
SELECT set_config('request.jwt.claim.sub', 'b2222222-2222-4222-8222-222222222222', true);
SELECT results_eq(
  $$SELECT target_user_id, notes FROM public.admin_grants$$,
  $$VALUES ('b1111111-1111-4111-8111-111111111111'::uuid, 'pgtap grant'::text)$$,
  'an administrator reads the grant log'
);
RESET ROLE;

SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT set_config('request.jwt.claim.role', 'anon', true);
SELECT throws_ok(
  $$SELECT 1 FROM public.rate_limits$$,
  '42501',
  NULL,
  'anonymous callers cannot read rate limits'
);
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
