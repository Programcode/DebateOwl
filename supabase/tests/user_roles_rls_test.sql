BEGIN;
SELECT plan(2);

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
  ('c1111111-1111-4111-8111-111111111111'),
  ('c2222222-2222-4222-8222-222222222222'),
  ('c3333333-3333-4333-8333-333333333333'),
  ('c4444444-4444-4444-8444-444444444444');
INSERT INTO public.user_roles (user_id, role) VALUES
  ('c1111111-1111-4111-8111-111111111111', 'user'),
  ('c2222222-2222-4222-8222-222222222222', 'admin'),
  ('c4444444-4444-4444-8444-444444444444', 'banned');

-- A regular user.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'c1111111-1111-4111-8111-111111111111', true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT results_eq(
  $$SELECT user_id, role FROM public.user_roles$$,
  $$VALUES ('c1111111-1111-4111-8111-111111111111'::uuid, 'user'::text)$$,
  'a user reads only their own role'
);

-- A user with no role row yet.
SELECT set_config('request.jwt.claim.sub', 'c3333333-3333-4333-8333-333333333333', true);

-- A banned user.
SELECT set_config('request.jwt.claim.sub', 'c4444444-4444-4444-8444-444444444444', true);

-- An administrator is still read-limited to their own row through the Data API.
SELECT set_config('request.jwt.claim.sub', 'c2222222-2222-4222-8222-222222222222', true);
SELECT results_eq(
  $$SELECT user_id FROM public.user_roles$$,
  $$VALUES ('c2222222-2222-4222-8222-222222222222'::uuid)$$,
  'an administrator reads other roles only through the admin function'
);
RESET ROLE;

SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT set_config('request.jwt.claim.role', 'anon', true);
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
