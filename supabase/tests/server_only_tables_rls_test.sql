BEGIN;
SELECT plan(2);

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

SELECT * FROM finish();
ROLLBACK;
