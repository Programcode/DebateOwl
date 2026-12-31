BEGIN;
SELECT plan(2);

INSERT INTO auth.users (id) VALUES
  ('c1111111-1111-4111-8111-111111111111'),
  ('c2222222-2222-4222-8222-222222222222');
INSERT INTO public.user_roles (user_id, role) VALUES
  ('c1111111-1111-4111-8111-111111111111', 'user'),
  ('c2222222-2222-4222-8222-222222222222', 'admin');

-- A regular user.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'c1111111-1111-4111-8111-111111111111', true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT results_eq(
  $$SELECT user_id, role FROM public.user_roles$$,
  $$VALUES ('c1111111-1111-4111-8111-111111111111'::uuid, 'user'::text)$$,
  'a user reads only their own role'
);

-- An administrator is still read-limited to their own row through the Data API.
SELECT set_config('request.jwt.claim.sub', 'c2222222-2222-4222-8222-222222222222', true);
SELECT results_eq(
  $$SELECT user_id FROM public.user_roles$$,
  $$VALUES ('c2222222-2222-4222-8222-222222222222'::uuid)$$,
  'an administrator reads other roles only through the admin function'
);
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
