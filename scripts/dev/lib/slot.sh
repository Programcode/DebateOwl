# Shared local-stack allocation. Source lock.sh before calling stack_slot_acquire.
source "$(dirname "${BASH_SOURCE[0]}")/state-dir.sh"
# Containers no gate or recipe uses. Skipping them saves image pulls (CI hit
# public.ecr.aws's anonymous data limit pulling studio on 2026-10-30) and RAM
# per stack, so two slots fit on the VPS. Storage and imgproxy stay: account
# deletion empties the user's storage buckets.
SUPABASE_START_EXCLUDE="studio,postgres-meta,logflare,vector,supavisor,realtime"
# Supabase's default ports (543xx) are ones Linux and macOS also hand to outgoing
# connections, so a start could find one taken. Use 243xx; slot 2 adds 100.
stack_slot_configure() {
  case "$1" in 1|2) ;; *) echo "Invalid stack slot: $1" >&2; return 1 ;; esac
  export DEBATELAB_STACK_SLOT="$1"
  local offset=$((($1 - 1) * 100))
  DB_LOCK="$DEV_STATE_DIR/debatelab-db.lock"
  FAKE_PROVIDER=debatelab-fake-openrouter
  if [ "$1" = 2 ]; then
    DB_LOCK="$DEV_STATE_DIR/debatelab-db.slot2.lock"
    FAKE_PROVIDER=debatelab-fake-openrouter-s2
  fi
  export FAKE_PROVIDER
  export APP_PORT=$((18081 + offset)) FAKE_PORT=$((18090 + offset)) COLLAB_PORT=$((12345 + offset))
  export APP_ORIGIN="http://127.0.0.1:$APP_PORT"
  export FAKE_OPENROUTER_URL="http://127.0.0.1:$FAKE_PORT"
  export COLLABORATION_PORT="$COLLAB_PORT"
  # Docker's next default subnet on the VPS overlaps the Pi's tailnet route.
  # Reserve one subnet per locked slot instead of depending on its free pool.
  STACK_SUBNET="10.254.$((230 + $1)).0/24"
  # CLI 2.121.0 maps config paths to env keys (dots become underscores).
  # Mailpit is [local_smtp], formerly [inbucket]. SMTP/POP3 host ports stay
  # disabled (0), as in today's defaults; the web/API port is allocated here.
  export SUPABASE_API_PORT=$((24321 + offset)) SUPABASE_DB_PORT=$((24322 + offset))
  export SUPABASE_DB_SHADOW_PORT=$((24320 + offset)) SUPABASE_STUDIO_PORT=$((24323 + offset))
  export SUPABASE_LOCAL_SMTP_PORT=$((24324 + offset))
  export SUPABASE_LOCAL_SMTP_SMTP_PORT=0 SUPABASE_LOCAL_SMTP_POP3_PORT=0
  export SUPABASE_ANALYTICS_PORT=$((24327 + offset)) SUPABASE_DB_POOLER_PORT=$((24329 + offset))
  export SUPABASE_EDGE_RUNTIME_INSPECTOR_PORT=$((8083 + offset))
  export SUPABASE_DB_URL="postgresql://postgres:postgres@127.0.0.1:$SUPABASE_DB_PORT/postgres"
}

# A stack killed before `supabase stop` leaves its network on the slot's subnet.
# The caller holds the slot lock, so an empty one is abandoned: remove it. Its
# database volume stays. Never touch one that still has containers, even stopped.
stack_subnet_reclaim() {
  local network subnet
  while read -r network; do
    subnet="$(docker network inspect "$network" --format '{{range .IPAM.Config}}{{.Subnet}}{{end}}' 2>/dev/null)" || continue
    [ "$subnet" = "$STACK_SUBNET" ] || continue
    if [ -n "$(docker ps -aq --filter "network=$network")" ]; then
      echo "$network still has containers on $STACK_SUBNET; stop its owning stack first" >&2
      return 1
    fi
    echo "Removing leftover empty network $network from $STACK_SUBNET"
    docker network rm "$network" >/dev/null || return 1
  done < <(docker network ls --filter label=com.supabase.cli.project --filter name=supabase_network_ --format '{{.Name}}')
}

stack_network_prepare() {
  local project_id network subnet
  project_id="$(basename "$1")"
  network="supabase_network_$project_id"
  if subnet="$(docker network inspect "$network" --format '{{range .IPAM.Config}}{{.Subnet}}{{end}}' 2>/dev/null)"; then
    if [ "$subnet" != "$STACK_SUBNET" ]; then
      echo "Existing $network uses $subnet instead of $STACK_SUBNET; stop its owning stack first" >&2
      return 1
    fi
  else
    stack_subnet_reclaim || return 1
    docker network create --driver bridge --subnet "$STACK_SUBNET" \
      --label "com.supabase.cli.project=$project_id" \
      --label "com.docker.compose.project=$project_id" "$network" >/dev/null
  fi
}

stack_slot_acquire() {
  local slots="${DEBATELAB_STACK_SLOTS:-2}" timeout="${1:-600}" waited=0 slot status
  case "$slots" in 1|2) ;; *) echo "DEBATELAB_STACK_SLOTS must be 1 or 2" >&2; return 1 ;; esac
  while :; do
    for ((slot=1; slot<=slots; slot++)); do
      stack_slot_configure "$slot"
      if lock_acquire "$DB_LOCK" 0 2>/dev/null; then
        echo "Acquired local Supabase slot $slot (DB $SUPABASE_DB_PORT, app $APP_PORT)"
        return 0
      else
        status=$?
        if [ "$status" -ne 1 ]; then
          echo "Stack lock helper failed (exit $status); check Python 3 and permissions on $DB_LOCK" >&2
          return "$status"
        fi
      fi
    done
    if [ "$waited" -ge "$timeout" ]; then
      echo "Timed out after ${timeout}s waiting for a local Supabase slot ($slots enabled)" >&2
      return 1
    fi
    sleep 1
    waited=$((waited + 1))
  done
}
