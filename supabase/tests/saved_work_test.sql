BEGIN;
SELECT plan(4);

-- Two students with one row in every table of saved work, none of it in a debate yet.
-- Work inside a debate goes when the debate does, which would hide a missing delete.
INSERT INTO auth.users (id) VALUES
  ('5a000000-0000-4000-8000-00000000000a'),
  ('5a000000-0000-4000-8000-00000000000b');
-- Only sources saved before debates existed have none, so the rule against that is off here.
ALTER TABLE public.sources DISABLE TRIGGER sources_require_debate;
DO $$
DECLARE
  student uuid;
  result_table text;
BEGIN
  FOREACH student IN ARRAY ARRAY['5a000000-0000-4000-8000-00000000000a', '5a000000-0000-4000-8000-00000000000b']::uuid[] LOOP
    INSERT INTO public.debates (id, user_id, motion) VALUES (student, student, 'This House would keep it');
    INSERT INTO public.current_debates (user_id, debate_id) VALUES (student, student);
    FOREACH result_table IN ARRAY ARRAY['cases', 'attacks', 'brainstorms', 'factoids', 'crossfires'] LOOP
      EXECUTE format('INSERT INTO public.%I (id, user_id, title, input, output) VALUES ($1, $1, ''Saved'', ''{}'', ''{}'')', result_table) USING student;
    END LOOP;
    INSERT INTO public.chats (id, user_id, title) VALUES (student, student, 'Saved');
    INSERT INTO public.flowcharts (id, user_id, title) VALUES (student, student, 'Saved');
    INSERT INTO public.sparring_sessions (id, user_id, motion, user_side, persona) VALUES (student, student, 'Saved', 'pro', 'coach');
    INSERT INTO public.sources (id, user_id, title, content, type) VALUES (student, student, 'Saved', 'Evidence', 'text');
    INSERT INTO public.source_folders (user_id, name) VALUES (student, 'Saved');
    INSERT INTO public.evidence_cards (user_id, claim, quote) VALUES (student, 'Claim', 'Quote');
    INSERT INTO public.api_keys (user_id, provider, key_ciphertext) VALUES (student, 'openai', 'ciphertext');
    INSERT INTO public.ai_run_results (user_id, feature, result_key) VALUES (student, 'generate', 'saved_1');
  END LOOP;
END;
$$;
ALTER TABLE public.sources ENABLE TRIGGER sources_require_debate;

-- The tables where a student has rows matching a condition.
CREATE FUNCTION pg_temp.tables_with(student uuid, tables text[], condition text DEFAULT 'true')
RETURNS SETOF text LANGUAGE plpgsql AS $$
DECLARE
  saved_table text;
  found_rows boolean;
BEGIN
  FOREACH saved_table IN ARRAY tables LOOP
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I WHERE user_id = $1 AND %s)', saved_table, condition) INTO found_rows USING student;
    IF found_rows THEN RETURN NEXT saved_table; END IF;
  END LOOP;
END;
$$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT set_config('request.jwt.claim.sub', '5a000000-0000-4000-8000-00000000000b', true);
SELECT public.attach_to_debate(kind, '5a000000-0000-4000-8000-00000000000b', '5a000000-0000-4000-8000-00000000000b')
FROM unnest(ARRAY['case', 'attack', 'brainstorm', 'factoids', 'crossfire', 'chat', 'flowchart', 'sparring', 'source']) AS kind;
SELECT set_config('request.jwt.claim.sub', '5a000000-0000-4000-8000-00000000000a', true);
SELECT public.clear_current_user_data();
RESET ROLE;

SELECT set_eq(
  $$SELECT pg_temp.tables_with('5a000000-0000-4000-8000-00000000000b',
    ARRAY['cases', 'attacks', 'brainstorms', 'factoids', 'crossfires', 'chats', 'flowcharts', 'sparring_sessions', 'sources'],
    'debate_id = user_id')$$,
  ARRAY['cases', 'attacks', 'brainstorms', 'factoids', 'crossfires', 'chats', 'flowcharts', 'sparring_sessions', 'sources'],
  'every kind of saved work can be moved into a debate'
);
SELECT is_empty(
  $$SELECT pg_temp.tables_with('5a000000-0000-4000-8000-00000000000a',
    ARRAY['debates', 'current_debates', 'cases', 'attacks', 'brainstorms', 'factoids', 'crossfires', 'chats', 'flowcharts',
      'sparring_sessions', 'sources', 'source_folders', 'evidence_cards', 'api_keys', 'ai_run_results'])$$,
  'deleting all my data empties every table of saved work'
);
SELECT is(
  (SELECT count(*) FROM pg_temp.tables_with('5a000000-0000-4000-8000-00000000000b',
    ARRAY['debates', 'current_debates', 'cases', 'attacks', 'brainstorms', 'factoids', 'crossfires', 'chats', 'flowcharts',
      'sparring_sessions', 'sources', 'source_folders', 'evidence_cards', 'api_keys', 'ai_run_results'])),
  15::bigint,
  'and touches nobody else''s'
);
SELECT ok(
  EXISTS (SELECT 1 FROM public.user_data_clear_markers WHERE user_id = '5a000000-0000-4000-8000-00000000000a'),
  'and leaves the marker that stops a running round from saving afterwards'
);

SELECT * FROM finish();
ROLLBACK;
