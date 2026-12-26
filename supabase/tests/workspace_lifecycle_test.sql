BEGIN;
SELECT plan(34);

-- Who can see, edit, share out, hand over and delete a workspace: its owner (…01),
-- the member who becomes the next owner (…02), a member who gets removed (…03),
-- a member who stays (…04) and an outsider with a workspace of their own (…05).
INSERT INTO auth.users (id)
SELECT format('51000000-0000-4000-8000-0000000000%s', lpad(i::text, 2, '0'))::uuid FROM generate_series(1, 5) AS i;

CREATE FUNCTION pg_temp.student(i int) RETURNS uuid LANGUAGE sql AS
$$SELECT format('51000000-0000-4000-8000-0000000000%s', lpad(i::text, 2, '0'))::uuid$$;
CREATE FUNCTION pg_temp.sign_in(i int) RETURNS void LANGUAGE sql AS
$$SELECT set_config('request.jwt.claim.sub', pg_temp.student(i)::text, true)$$;
-- These read past row security, so a refusal below never comes from a wrong id or an old revision.
CREATE FUNCTION pg_temp.shared() RETURNS public.workspaces LANGUAGE sql SECURITY DEFINER AS
$$SELECT * FROM public.workspaces WHERE title = 'Shared'$$;
CREATE FUNCTION pg_temp.document_in(workspace_title text) RETURNS uuid LANGUAGE sql SECURITY DEFINER AS
$$SELECT d.id FROM public.workspace_documents d JOIN public.workspaces w ON w.id = d.workspace_id
  WHERE w.title = workspace_title AND d.side = 'pro' AND d.position = 0$$;
CREATE FUNCTION pg_temp.access(action text, i int) RETURNS bigint LANGUAGE sql AS
$$SELECT public.change_workspace_access((pg_temp.shared()).id, action, pg_temp.student(i), (pg_temp.shared()).revision, gen_random_uuid())$$;
CREATE FUNCTION pg_temp.state(action text) RETURNS bigint LANGUAGE sql AS
$$SELECT public.change_workspace_state((pg_temp.shared()).id, action, (pg_temp.shared()).revision, gen_random_uuid())$$;
CREATE FUNCTION pg_temp.rename(new_title text, workspace_title text DEFAULT 'Shared', behind int DEFAULT 0) RETURNS bigint LANGUAGE sql AS
$$SELECT public.update_workspace_document((pg_temp.shared()).id, pg_temp.document_in(workspace_title), new_title,
  NULL, NULL, NULL, false, NULL, (pg_temp.shared()).revision - behind, gen_random_uuid())$$;
CREATE FUNCTION pg_temp.add(kind text) RETURNS uuid LANGUAGE sql AS
$$SELECT CASE kind
  WHEN 'source' THEN public.save_workspace_source((pg_temp.shared()).id, gen_random_uuid(), 'Study', 'Evidence', 'url', '{"url":"https://example.com"}', '{"title":"Study"}')
  WHEN 'thread' THEN public.create_workspace_thread((pg_temp.shared()).id, gen_random_uuid(), 'Both sides')
  WHEN 'result' THEN public.save_workspace_artifact((pg_temp.shared()).id, gen_random_uuid(), gen_random_uuid(), pg_temp.document_in('Shared'), 0,
    'attack', 'complete', '{}', '{}', '{}') END$$;

SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SET LOCAL ROLE authenticated;
SELECT pg_temp.sign_in(1);
SELECT lives_ok($$SELECT public.create_workspace('Motion', 'Shared', 'en', gen_random_uuid())$$, 'a student creates a workspace');
SELECT pg_temp.sign_in(5);
SELECT lives_ok($$SELECT public.create_workspace('Motion', 'Private', 'en', gen_random_uuid())$$, 'another student creates their own');
RESET ROLE;
INSERT INTO public.workspace_members (workspace_id, user_id)
SELECT (pg_temp.shared()).id, pg_temp.student(i) FROM generate_series(2, 4) AS i;
SET LOCAL ROLE authenticated;

SELECT pg_temp.sign_in(3);
SELECT lives_ok($$SELECT pg_temp.rename('Opening')$$, 'a member edits a file');
SELECT is((SELECT title FROM public.workspace_documents WHERE id = pg_temp.document_in('Shared')), 'Opening', 'and the edit is saved');
SELECT lives_ok($$SELECT pg_temp.add(kind) FROM unnest(ARRAY['source', 'thread', 'result']) AS kind$$, 'a member adds a source, a team thread and a tool result');
SELECT is(
  (SELECT count(*) FROM public.workspace_sources) + (SELECT count(*) FROM public.workspace_threads) + (SELECT count(*) FROM public.workspace_artifacts),
  3::bigint, 'and sees all three');
SELECT throws_ok($$SELECT pg_temp.rename('Stale', behind => 1)$$, 'P0001', 'workspace conflict', 'an edit made on an old version is refused, not written over a newer one');
SELECT throws_ok($$SELECT pg_temp.rename('Taken', 'Private')$$, 'P0001', 'workspace unavailable', 'a file from someone else''s workspace cannot be edited through this one');
SELECT throws_ok(
  $$SELECT public.update_workspace_document((pg_temp.shared()).id, pg_temp.document_in('Shared'), NULL, NULL, NULL,
    pg_temp.student(5), true, NULL, (pg_temp.shared()).revision, gen_random_uuid())$$,
  'P0001', 'workspace unavailable', 'an outsider cannot be assigned to a file');
SELECT throws_ok(
  $$SELECT public.create_workspace_document((pg_temp.shared()).id, 'Copy', 'pro', pg_temp.document_in('Private'), (pg_temp.shared()).revision, gen_random_uuid())$$,
  'P0001', 'workspace unavailable', 'a file from someone else''s workspace cannot be copied out');

SELECT pg_temp.sign_in(5);
SELECT throws_ok($$SELECT pg_temp.rename('Outsider')$$, 'P0001', 'workspace unavailable', 'an outsider cannot edit a file');
SELECT throws_ok(
  $$SELECT public.create_workspace_document((pg_temp.shared()).id, 'Outsider', 'pro', NULL, (pg_temp.shared()).revision, gen_random_uuid())$$,
  'P0001', 'workspace unavailable', 'an outsider cannot add a file');
SELECT throws_ok(format('SELECT pg_temp.add(%L)', kind), 'P0001', 'workspace unavailable', 'an outsider cannot add a ' || kind)
FROM unnest(ARRAY['source', 'thread', 'result']) AS kind;
SELECT is(
  (SELECT count(*) FROM public.workspace_sources) + (SELECT count(*) FROM public.workspace_threads) + (SELECT count(*) FROM public.workspace_artifacts),
  0::bigint, 'or see any');

SELECT pg_temp.sign_in(3);
SELECT throws_ok($$SELECT pg_temp.access('remove', 1)$$, 'P0001', 'workspace unavailable', 'a member cannot remove the owner');
SELECT pg_temp.sign_in(1);
SELECT lives_ok($$SELECT pg_temp.access('remove', 3)$$, 'the owner removes a member');
SELECT pg_temp.sign_in(3);
SELECT is_empty($$SELECT id FROM public.workspaces$$, 'a removed member can no longer see the workspace');
SELECT throws_ok($$SELECT pg_temp.rename('Removed')$$, 'P0001', 'workspace unavailable', 'or edit it');

SELECT pg_temp.sign_in(1);
SELECT throws_ok($$SELECT pg_temp.access('propose_transfer', 5)$$, 'P0001', 'workspace unavailable', 'an outsider cannot be offered ownership');
SELECT lives_ok($$SELECT pg_temp.access('propose_transfer', 2)$$, 'the owner offers ownership to a member');
SELECT pg_temp.sign_in(4);
SELECT throws_ok($$SELECT pg_temp.access('accept_transfer', 4)$$, 'P0001', 'workspace unavailable', 'nobody else can take the offer');
SELECT pg_temp.sign_in(2);
SELECT lives_ok($$SELECT pg_temp.access('accept_transfer', 2)$$, 'the member accepts');
SELECT is((pg_temp.shared()).owner_id, pg_temp.student(2), 'and owns the workspace');

RESET ROLE;
DELETE FROM auth.users WHERE id = pg_temp.student(1);
SELECT is(
  (SELECT count(*) FROM public.workspace_documents WHERE workspace_id = (pg_temp.shared()).id), 8::bigint,
  'deleting the old owner''s account keeps the workspace and its files');
SET LOCAL ROLE authenticated;

SELECT pg_temp.sign_in(4);
SELECT throws_ok($$SELECT pg_temp.state('delete')$$, 'P0001', 'workspace unavailable', 'a member cannot delete the workspace');
SELECT pg_temp.sign_in(2);
SELECT lives_ok($$SELECT pg_temp.state('delete')$$, 'the owner deletes it');
SELECT throws_ok($$SELECT pg_temp.rename('Deleted')$$, 'P0001', 'workspace unavailable', 'a deleted workspace cannot be edited');
SELECT pg_temp.sign_in(4);
SELECT throws_ok($$SELECT pg_temp.state('restore')$$, 'P0001', 'workspace unavailable', 'a member cannot restore it');
RESET ROLE;
UPDATE public.workspaces SET deleted_at = now() - interval '31 days' WHERE title = 'Shared';
SET LOCAL ROLE authenticated;
SELECT pg_temp.sign_in(2);
SELECT throws_ok($$SELECT pg_temp.state('restore')$$, 'P0001', 'workspace unavailable', 'the owner cannot restore it after 30 days');
RESET ROLE;
UPDATE public.workspaces SET deleted_at = now() WHERE title = 'Shared';
SET LOCAL ROLE authenticated;
SELECT lives_ok($$SELECT pg_temp.state('restore')$$, 'and can before then');

SELECT lives_ok($$SELECT public.clear_current_user_data()$$, 'the owner deletes all their own data');
SELECT is(
  (SELECT count(*) FROM public.workspace_documents WHERE workspace_id = (pg_temp.shared()).id), 8::bigint,
  'which leaves the shared workspace alone');

SELECT * FROM finish();
ROLLBACK;
