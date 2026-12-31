BEGIN;
SELECT plan(4);

-- What the browser may do, checked across every table and function instead of
-- one at a time. A migration that opens something new must change a list here.

SELECT is_empty(
  $$SELECT relname FROM pg_class
    WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p') AND NOT relrowsecurity$$,
  'every public table has row level security on'
);

-- Table grants let clients query these tables, so the policy is all that keeps
-- one student from another's work. Each must tie the row to the caller.
SELECT set_eq(
  $$SELECT tablename || ': ' || policyname
    FROM pg_policies, LATERAL (VALUES (qual), (with_check)) AS rule(expression)
    WHERE schemaname = 'public' AND roles && ARRAY['public', 'anon', 'authenticated']::name[]
      AND expression IS NOT NULL
      AND expression !~ '= \( SELECT auth\.uid\(\)|\( SELECT auth\.uid\(\) AS uid\) = |= auth\.uid\(\)|auth\.uid\(\) = |private\.is_current_workspace_member\('$$,
  ARRAY['curated_sources: Authenticated users can read active curated sources'],
  'every policy limits rows to the caller, except the shared curated sources'
);

SELECT set_eq(
  $$SELECT relname || ': ' || string_agg(DISTINCT operation, ' ' ORDER BY operation)
    FROM pg_class, unnest(ARRAY['anon', 'authenticated']) AS client, unnest(ARRAY['INSERT', 'UPDATE', 'DELETE']) AS operation
    WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p')
      AND CASE operation WHEN 'DELETE' THEN has_table_privilege(client, pg_class.oid, operation)
        ELSE has_any_column_privilege(client, pg_class.oid, operation) END
    GROUP BY relname$$,
  ARRAY(
    SELECT saved_work || ': DELETE INSERT UPDATE' FROM unnest(ARRAY[
      'api_keys', 'attacks', 'brainstorms', 'cases', 'chats', 'crossfires', 'curated_sources', 'current_debates',
      'debates', 'evidence_cards', 'factoids', 'flowcharts', 'messages', 'source_files', 'source_folders', 'sources'
    ]) AS saved_work
  ) || ARRAY[
    'debate_context_pins: DELETE INSERT', 'sparring_sessions: DELETE',
    'user_announcement_dismissals: INSERT', 'user_settings: UPDATE'
  ],
  'clients write only their saved work and settings, never the AI spend ledger, scores, plans, limits or roles'
);

SELECT set_eq(
  $$SELECT proname::text FROM pg_proc
    WHERE pronamespace = 'public'::regnamespace AND prorettype <> 'trigger'::regtype
      AND has_function_privilege('authenticated', oid, 'EXECUTE')$$,
  ARRAY[
    'ai_usage_today', 'attach_to_debate', 'clear_current_user_data', 'get_shared_item', 'redeem_promo_code_atomic',
    'get_published_demo_round', 'list_published_demo_rounds',
    'change_workspace_access', 'change_workspace_state', 'create_workspace', 'create_workspace_comment',
    'create_workspace_document', 'create_workspace_proposal', 'create_workspace_thread', 'create_workspace_version',
    'get_workspace_version_snapshot', 'reply_workspace_comment', 'resolve_workspace_comment', 'restore_workspace_version',
    'save_workspace_artifact', 'save_workspace_source', 'save_workspace_thread_message', 'update_workspace_document'
  ],
  'signed-in users can call only these functions'
);

SELECT * FROM finish();
ROLLBACK;
