BEGIN;
SELECT plan(19);

SELECT ok(
  NOT has_table_privilege('anon', 'public.published_demo_rounds', 'SELECT,INSERT,UPDATE,DELETE')
    AND NOT has_table_privilege('authenticated', 'public.published_demo_rounds', 'SELECT,INSERT,UPDATE,DELETE'),
  'clients hold no privilege on the published rounds table, so the delete token hash and session id stay server-side'
);
SELECT ok(
  NOT has_function_privilege('anon', 'public.publish_demo_round(text, uuid, text, text, jsonb, boolean, text)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.publish_demo_round(text, uuid, text, text, jsonb, boolean, text)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.unpublish_demo_round(text, text)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.unpublish_demo_round(text, text)', 'EXECUTE'),
  'only the service role can publish or unpublish a round'
);
SELECT ok(
  NOT has_function_privilege('anon', 'public.claim_demo_publish_reading(uuid, integer, integer)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.claim_demo_publish_reading(uuid, integer, integer)', 'EXECUTE')
    AND has_function_privilege('service_role', 'public.claim_demo_publish_reading(uuid, integer, integer)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.remove_published_demo_round(text)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.remove_published_demo_round(text)', 'EXECUTE')
    AND has_function_privilege('service_role', 'public.remove_published_demo_round(text)', 'EXECUTE'),
  'only the service role can reserve a paid reading or take a round down'
);

CREATE TEMP TABLE results (label text, status text, indexable boolean, slug text);
INSERT INTO results SELECT 'first', * FROM public.publish_demo_round(
  'aaaaaaaaaaaa', 'a1000000-0000-4000-8000-000000000001', 'This House would ban homework', 'for',
  '[{"argument":"a","rebuttal":"b","judgeNote":"c"}]', true, repeat('1', 64));
INSERT INTO results SELECT 'same-session', * FROM public.publish_demo_round(
  'bbbbbbbbbbbb', 'a1000000-0000-4000-8000-000000000001', 'This House would ban homework', 'for',
  '[{"argument":"a","rebuttal":"b","judgeNote":"c"}]', true, repeat('2', 64));
INSERT INTO results SELECT 'same-motion', * FROM public.publish_demo_round(
  'cccccccccccc', 'a1000000-0000-4000-8000-000000000002', '  this house would BAN homework ', 'for',
  '[{"argument":"a","rebuttal":"b","judgeNote":"c"}]', true, repeat('3', 64));
INSERT INTO results SELECT 'other-side', * FROM public.publish_demo_round(
  'dddddddddddd', 'a1000000-0000-4000-8000-000000000003', 'This House would ban homework', 'against',
  '[{"argument":"a","rebuttal":"b","judgeNote":"c"}]', true, repeat('4', 64));
INSERT INTO results SELECT 'thin', * FROM public.publish_demo_round(
  'eeeeeeeeeeee', 'a1000000-0000-4000-8000-000000000004', 'This House would abolish exams', 'for',
  '[{"argument":"a","rebuttal":"b","judgeNote":"c"}]', false, repeat('5', 64));

SELECT results_eq(
  $$SELECT label, status, indexable, slug FROM results ORDER BY label$$,
  $$VALUES ('first', 'ok', true, 'aaaaaaaaaaaa'), ('other-side', 'ok', true, 'dddddddddddd'),
           ('same-motion', 'ok', false, 'cccccccccccc'), ('same-session', 'already_published', true, 'aaaaaaaaaaaa'),
           ('thin', 'ok', false, 'eeeeeeeeeeee')$$,
  'one page per session (a second publish learns the first one), and only the first indexable round on a motion and side stays indexable'
);

SELECT is(
  (SELECT status FROM public.publish_demo_round(
    'ffffffffffff', 'a1000000-0000-4000-8000-000000000005', repeat('[email removed] ', 60), 'for',
    '[{"argument":"a","rebuttal":"b","judgeNote":"c"}]', false, repeat('6', 64))),
  'ok',
  'a motion that redaction lengthened past 200 characters is stored'
);

SET LOCAL ROLE anon;
SELECT is(
  (SELECT motion FROM public.get_published_demo_round('eeeeeeeeeeee')),
  'This House would abolish exams',
  'anyone can read a published round, indexable or not'
);
SELECT is_empty(
  $$SELECT * FROM public.get_published_demo_round('zzzzzzzzzzzz')$$,
  'an unknown slug returns no row'
);
SELECT set_eq(
  $$SELECT slug FROM public.list_published_demo_rounds(50)$$,
  ARRAY['aaaaaaaaaaaa', 'dddddddddddd'],
  'the listing holds the indexable rounds only'
);
SELECT is(
  (SELECT count(*)::integer FROM public.list_published_demo_rounds(1)),
  1,
  'the listing honours its limit'
);
SELECT throws_ok(
  $$SELECT * FROM public.published_demo_rounds$$,
  '42501',
  NULL,
  'anon cannot select the table directly'
);
RESET ROLE;

SELECT ok(
  NOT public.unpublish_demo_round('aaaaaaaaaaaa', repeat('9', 64)),
  'a wrong delete token removes nothing'
);
SELECT ok(
  public.unpublish_demo_round('aaaaaaaaaaaa', repeat('1', 64)),
  'the matching delete token removes the round'
);
SELECT is_empty(
  $$SELECT 1 FROM public.published_demo_rounds WHERE slug = 'aaaaaaaaaaaa'$$,
  'and the row is gone'
);

-- The session behind round 'dddddddddddd', and one that never published.
INSERT INTO public.demo_round_sessions (id, ip_hash, turns)
VALUES ('a1000000-0000-4000-8000-000000000003', repeat('a', 64), 2), ('a1000000-0000-4000-8000-000000000009', repeat('b', 64), 2);
DELETE FROM public.demo_round_days;

SELECT is(
  ARRAY(SELECT public.claim_demo_publish_reading('a1000000-0000-4000-8000-000000000009', 2, 100) FROM generate_series(1, 3)),
  ARRAY['ok', 'ok', 'publish_limit'],
  'a session gets its paid readings and not one more'
);
SELECT is(
  (SELECT model_calls FROM public.demo_round_days),
  2,
  'each reading counts toward the demo''s daily model calls, a refused one does not'
);
SELECT is(
  ARRAY(SELECT public.claim_demo_publish_reading('a1000000-0000-4000-8000-000000000003', 9, cap) FROM unnest(ARRAY[2, 3, 3]) AS cap),
  ARRAY['daily_limit', 'ok', 'daily_limit'],
  'the daily cap on model calls stops a reading too'
);
SELECT is(
  public.claim_demo_publish_reading('a1000000-0000-4000-8000-00000000ffff', 9, 100),
  'publish_limit',
  'an unknown session gets no reading'
);

SELECT is(
  ARRAY[public.remove_published_demo_round('dddddddddddd'), public.remove_published_demo_round('dddddddddddd')],
  ARRAY[true, false],
  'an admin takedown says whether a round was there'
);
SELECT is(
  (SELECT count(*)::integer FROM public.published_demo_rounds WHERE slug = 'dddddddddddd')
    || ' ' || public.claim_demo_publish_reading('a1000000-0000-4000-8000-000000000003', 9, 100),
  '0 publish_limit',
  'the row is gone and its session cannot publish it again'
);

SELECT * FROM finish();
ROLLBACK;
