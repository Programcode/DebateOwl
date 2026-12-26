BEGIN;
SELECT plan(15);

INSERT INTO auth.users (id)
VALUES
  ('11111111-1111-4111-8111-111111111111'),
  ('22222222-2222-4222-8222-222222222222'),
  ('33333333-3333-4333-8333-333333333333'),
  ('44444444-4444-4444-8444-444444444444');

SELECT ok(
  NOT has_table_privilege('anon', 'public.workspaces', 'SELECT')
    AND NOT has_table_privilege('anon', 'public.workspace_members', 'SELECT')
    AND NOT has_table_privilege('anon', 'public.workspace_documents', 'SELECT')
    AND NOT has_table_privilege('anon', 'public.workspace_audit_events', 'SELECT'),
  'anonymous callers have no workspace table access'
);
SELECT ok(
  NOT has_table_privilege('authenticated', 'public.workspaces', 'INSERT,UPDATE,DELETE')
    AND NOT has_table_privilege('authenticated', 'public.workspace_members', 'INSERT,UPDATE,DELETE')
    AND NOT has_table_privilege('authenticated', 'public.workspace_documents', 'INSERT,UPDATE,DELETE')
    AND NOT has_table_privilege('authenticated', 'public.workspace_audit_events', 'INSERT,UPDATE,DELETE'),
  'authenticated callers cannot mutate workspace tables directly'
);

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT lives_ok(
  $$SELECT public.create_workspace(
    'First motion', 'First workspace', 'en', 'aaaaaaaa-0000-4000-8000-000000000001'
  )$$,
  'the first owner can create a workspace through the RPC'
);

RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '44444444-4444-4444-8444-444444444444', true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT lives_ok(
  $$SELECT public.create_workspace(
    'Second motion', 'Second workspace', 'en', 'aaaaaaaa-0000-4000-8000-000000000002'
  )$$,
  'another owner can create an independent workspace'
);

RESET ROLE;
INSERT INTO public.workspace_members (workspace_id, user_id)
SELECT id, '22222222-2222-4222-8222-222222222222'
FROM public.workspaces
WHERE owner_id = '11111111-1111-4111-8111-111111111111';

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT results_eq(
  $$SELECT count(*)::bigint FROM public.workspaces$$,
  ARRAY[1::bigint],
  'an owner reads only their workspace'
);

RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT results_eq(
  $$SELECT title FROM public.workspaces$$,
  ARRAY['First workspace'::text],
  'a member reads their workspace'
);
SELECT results_eq(
  $$SELECT count(*)::bigint FROM public.workspace_members$$,
  ARRAY[2::bigint],
  'a member reads the membership roster for their workspace'
);
SELECT results_eq(
  $$SELECT count(*)::bigint FROM public.workspace_documents$$,
  ARRAY[8::bigint],
  'a member reads documents from their workspace'
);
SELECT results_eq(
  $$SELECT count(*)::bigint FROM public.workspace_audit_events$$,
  ARRAY[1::bigint],
  'a member reads audit events from their workspace'
);
SELECT set_config(
  'test.workspace_id',
  (SELECT id::text FROM public.workspaces LIMIT 1),
  true
);

RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT results_eq(
  $$SELECT count(*)::bigint FROM public.workspaces$$,
  ARRAY[0::bigint],
  'an outsider reads no workspaces'
);
SELECT results_eq(
  $$SELECT count(*)::bigint FROM public.workspace_members$$,
  ARRAY[0::bigint],
  'an outsider reads no workspace members'
);
SELECT results_eq(
  $$SELECT count(*)::bigint FROM public.workspace_documents$$,
  ARRAY[0::bigint],
  'an outsider reads no workspace documents'
);
SELECT results_eq(
  $$SELECT count(*)::bigint FROM public.workspace_audit_events$$,
  ARRAY[0::bigint],
  'an outsider reads no workspace audit events'
);
SELECT throws_ok(
  $$SELECT public.change_workspace_state(
    current_setting('test.workspace_id')::uuid,
    'archive', 0, 'aaaaaaaa-0000-4000-8000-000000000006'
  )$$,
  'P0001',
  'workspace unavailable',
  'an outsider cannot infer or mutate a workspace by ID'
);

RESET ROLE;
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT set_config('request.jwt.claim.role', 'anon', true);

RESET ROLE;
SELECT throws_ok(
  $$DELETE FROM auth.users WHERE id = '11111111-1111-4111-8111-111111111111'$$,
  '23503', NULL,
  'the restrictive owner foreign key blocks raw owner deletion'
);

SELECT * FROM finish();
ROLLBACK;
