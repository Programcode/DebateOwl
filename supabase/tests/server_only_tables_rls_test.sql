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

-- Returns how many rows a query exposes; a privilege rejection exposes none.
CREATE FUNCTION pg_temp.visible_rows(query text)
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE visible bigint;
BEGIN
  EXECUTE format('SELECT count(*) FROM (%s) AS rows', query) INTO visible;
  RETURN visible;
EXCEPTION WHEN insufficient_privilege THEN
  RETURN 0;
END;
$$;

-- Stripe webhook idempotency records and clear-data markers belong to backend
-- code only: the service role and SECURITY DEFINER functions.
SELECT ok(
  NOT has_table_privilege('anon', 'public.webhook_events', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
    AND NOT has_table_privilege('authenticated', 'public.webhook_events', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
    AND NOT has_table_privilege('anon', 'public.user_data_clear_markers', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
    AND NOT has_table_privilege('authenticated', 'public.user_data_clear_markers', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE'),
  'clients hold no table privileges on server-only tables'
);
-- A privilege list passed to has_table_privilege means "any of", so check each one.
SELECT ok(
  (SELECT bool_and(has_table_privilege('service_role', relation, privilege))
    FROM unnest(ARRAY['public.webhook_events', 'public.user_data_clear_markers']) AS relation,
      unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE']) AS privilege),
  'the service role keeps every privilege on server-only tables'
);

INSERT INTO auth.users (id) VALUES ('a1111111-1111-4111-8111-111111111111');
INSERT INTO public.webhook_events (id, event_type) VALUES ('evt_pgtap', 'checkout.session.completed');
INSERT INTO public.user_data_clear_markers (user_id, cleared_at)
VALUES ('a1111111-1111-4111-8111-111111111111', now());

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a1111111-1111-4111-8111-111111111111', true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
RESET ROLE;

SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT set_config('request.jwt.claim.role', 'anon', true);
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
