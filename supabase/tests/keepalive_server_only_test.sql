BEGIN;
SELECT plan(3);

SELECT ok(
  NOT has_table_privilege('anon', 'public.keepalive_events', 'SELECT,INSERT,UPDATE,DELETE')
    AND NOT has_table_privilege('anon', 'public.keepalive_heartbeat', 'SELECT,INSERT,UPDATE,DELETE')
    AND NOT has_table_privilege('authenticated', 'public.keepalive_events', 'SELECT,INSERT,UPDATE,DELETE')
    AND NOT has_table_privilege('authenticated', 'public.keepalive_heartbeat', 'SELECT,INSERT,UPDATE,DELETE'),
  'clients hold no privilege on the keepalive tables'
);

-- The monitor's own path: REST upsert of the heartbeat and an event insert.
SET LOCAL ROLE service_role;
SELECT set_config('request.jwt.claim.role', 'service_role', true);
SELECT lives_ok(
  $$INSERT INTO public.keepalive_heartbeat (id, touched_at, source)
    VALUES ('external-keepalive', now(), 'external-keepalive-monitor')
    ON CONFLICT (id) DO UPDATE SET touched_at = excluded.touched_at, source = excluded.source$$,
  'the service role can still upsert the heartbeat'
);
SELECT lives_ok(
  $$INSERT INTO public.keepalive_events (source) VALUES ('external-keepalive-monitor')$$,
  'the service role can still record a keepalive event'
);
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
