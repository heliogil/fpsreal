#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="/opt/pc-builder-br"
REPO_SLUG="heliogil/fpsreal"
LOCK_FILE="/run/pcb-deploy.lock"
REQUIRED_CHECKS=("TypeScript check" "API smoke + contract tests")

log() {
  echo "[pcb-deploy] $(date -u +%Y-%m-%dT%H:%M:%SZ) $*"
}

clean_alembic_rev() {
  printf '%s\n' "$1" | grep -v '^INFO ' | tr '\n' ' ' | sed 's/  */ /g; s/^ //; s/ $//'
}

# 1. Evita execuções concorrentes
exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  log "[SKIP_LOCK] Outra instancia ja esta em execucao."
  exit 0
fi

cd "$REPO_DIR"

# 2. Recusa deploy se houver alterações locais não commitadas
if [ -n "$(git status --porcelain)" ]; then
  log "[ABORT_DIRTY] VPS possui alteracoes locais nao commitadas — deploy abortado:"
  git status --short
  exit 1
fi

# 3. Fetch origin/main e checa no-op
git fetch -q origin main
LOCAL_SHA="$(git rev-parse HEAD)"
REMOTE_SHA="$(git rev-parse origin/main)"

if [ "$LOCAL_SHA" = "$REMOTE_SHA" ]; then
  log "[NOOP] HEAD=${LOCAL_SHA} ja esta alinhado com origin/main (sem build)."
  exit 0
fi

log "[CHECK_CI] Novo commit detectado: local=${LOCAL_SHA:0:7} remote=${REMOTE_SHA:0:7}"

# 4. Guarda de CI: só aplica se TypeScript check e API smoke + contract tests estiverem success
CHECK_URL="https://api.github.com/repos/${REPO_SLUG}/commits/${REMOTE_SHA}/check-runs"
TMP_JSON="$(mktemp)"
trap 'rm -f "$TMP_JSON"' EXIT

HTTP_CODE="$(curl -sS -m 15 -o "$TMP_JSON" -w "%{http_code}" \
  -H "Accept: application/vnd.github+json" \
  "$CHECK_URL" || echo "000")"

if [ "$HTTP_CODE" != "200" ]; then
  log "[CI_GUARD_ERROR] Nao foi possivel consultar check-runs (HTTP ${HTTP_CODE}) para ${REMOTE_SHA:0:7} — deploy nao aplicado."
  exit 1
fi

set +e
GUARD_OUT="$(python3 - "$TMP_JSON" "${REQUIRED_CHECKS[@]}" <<'PY'
import json, sys

data = json.load(open(sys.argv[1], encoding="utf-8"))
required = sys.argv[2:]
runs = {}
for r in data.get("check_runs", []):
    name = r.get("name")
    if name not in runs or r.get("id", 0) > runs[name].get("id", 0):
        runs[name] = r

missing = []
not_ready = []
failed = []
for name in required:
    r = runs.get(name)
    if not r:
        missing.append(name)
    elif r.get("status") != "completed":
        not_ready.append(f"{name}={r.get('status')}")
    elif r.get("conclusion") != "success":
        failed.append(f"{name}={r.get('conclusion')}")

if failed:
    print("FAILED:" + ",".join(failed))
    sys.exit(2)
if missing or not_ready:
    parts = [f"missing={','.join(missing)}"] if missing else []
    if not_ready:
        parts.append(f"pending={','.join(not_ready)}")
    print("PENDING:" + ";".join(parts))
    sys.exit(3)

print("OK:" + ",".join(f"{n}=success" for n in required))
sys.exit(0)
PY
)"
GUARD_RC=$?
set -e

if [ "$GUARD_RC" -eq 3 ]; then
  log "[CI_GUARD_PENDING] sha=${REMOTE_SHA:0:7} ${GUARD_OUT} — aguardando proximo ciclo."
  exit 0
elif [ "$GUARD_RC" -ne 0 ]; then
  log "[CI_GUARD_BLOCK] sha=${REMOTE_SHA:0:7} ${GUARD_OUT} — deploy bloqueado."
  exit 1
fi

log "[CI_GUARD_OK] sha=${REMOTE_SHA:0:7} ${GUARD_OUT}"

# 5. Tags de rollback antes de trocar
TS="$(date +%Y%m%d-%H%M%S)"
docker tag pc-builder-br-pcb_web "pcb-web-rollback:${TS}" || true
docker tag pc-builder-br-pcb_api "pcb-api-rollback:${TS}" || true
log "[ROLLBACK_TAG] pcb-web-rollback:${TS} pcb-api-rollback:${TS}"

# 6. Checkout e rebuild/restart
git checkout -q -B main origin/main
docker compose build pcb_api pcb_web
docker compose up -d --no-deps pcb_api pcb_web

# 6.5. Migrations Alembic obrigatórias (falha ruidosa: nunca imprime DEPLOY_OK nem faz downgrade automático)
MIG_READY=0
for i in $(seq 1 30); do
  if docker exec pcb_api true >/dev/null 2>&1; then
    MIG_READY=1
    break
  fi
  sleep 1
done
if [ "$MIG_READY" -ne 1 ]; then
  log "[DEPLOY_FAIL] migrations sha=${REMOTE_SHA} rollback_tag=${TS} — container pcb_api indisponivel para alembic"
  exit 1
fi

set +e
ALEMBIC_CURRENT_RAW="$(docker exec pcb_api alembic current 2>&1)"
ALEMBIC_CURRENT_RC=$?
ALEMBIC_HEADS_RAW="$(docker exec pcb_api alembic heads 2>&1)"
ALEMBIC_HEADS_RC=$?
set -e

if [ "$ALEMBIC_CURRENT_RC" -ne 0 ] || [ "$ALEMBIC_HEADS_RC" -ne 0 ]; then
  log "[DEPLOY_FAIL] migrations sha=${REMOTE_SHA} rollback_tag=${TS} — falha ao consultar alembic current/heads"
  [ "$ALEMBIC_CURRENT_RC" -ne 0 ] && log "[DEPLOY_FAIL] alembic current: ${ALEMBIC_CURRENT_RAW}"
  [ "$ALEMBIC_HEADS_RC" -ne 0 ] && log "[DEPLOY_FAIL] alembic heads: ${ALEMBIC_HEADS_RAW}"
  exit 1
fi

ALEMBIC_CURRENT_BEFORE="$(clean_alembic_rev "$ALEMBIC_CURRENT_RAW")"
ALEMBIC_HEADS="$(clean_alembic_rev "$ALEMBIC_HEADS_RAW")"
log "[MIGRATIONS_CHECK] before='${ALEMBIC_CURRENT_BEFORE}' heads='${ALEMBIC_HEADS}'"

set +e
ALEMBIC_UPGRADE_OUT="$(docker exec pcb_api alembic upgrade head 2>&1)"
ALEMBIC_UPGRADE_RC=$?
set -e

if [ "$ALEMBIC_UPGRADE_RC" -ne 0 ]; then
  log "[DEPLOY_FAIL] migrations sha=${REMOTE_SHA} rollback_tag=${TS} rc=${ALEMBIC_UPGRADE_RC} — alembic upgrade head falhou"
  log "[DEPLOY_FAIL] ${ALEMBIC_UPGRADE_OUT}"
  exit 1
fi

set +e
ALEMBIC_CURRENT_AFTER_RAW="$(docker exec pcb_api alembic current 2>&1)"
ALEMBIC_CURRENT_AFTER_RC=$?
set -e
if [ "$ALEMBIC_CURRENT_AFTER_RC" -ne 0 ]; then
  log "[DEPLOY_FAIL] migrations sha=${REMOTE_SHA} rollback_tag=${TS} — falha ao confirmar alembic current apos upgrade"
  log "[DEPLOY_FAIL] ${ALEMBIC_CURRENT_AFTER_RAW}"
  exit 1
fi
ALEMBIC_CURRENT_AFTER="$(clean_alembic_rev "$ALEMBIC_CURRENT_AFTER_RAW")"

if [ "$ALEMBIC_CURRENT_BEFORE" = "$ALEMBIC_HEADS" ]; then
  log "[MIGRATIONS_OK] sem migrations pendentes (current = head: ${ALEMBIC_CURRENT_AFTER})"
else
  log "[MIGRATIONS_OK] migrations aplicadas: ${ALEMBIC_CURRENT_BEFORE} -> ${ALEMBIC_CURRENT_AFTER}"
  APPLIED_LINES="$(echo "$ALEMBIC_UPGRADE_OUT" | grep 'Running upgrade' || true)"
  if [ -n "$APPLIED_LINES" ]; then
    log "[MIGRATIONS_APPLIED] ${APPLIED_LINES}"
  fi
fi

# 7. Health check (até 60x3s)
for i in $(seq 1 60); do
  if curl -sf http://127.0.0.1:8100/health | grep -q '"db":"connected"' \
     && curl -sf -o /dev/null http://127.0.0.1:3100/; then
    log "[DEPLOY_OK] sha=${REMOTE_SHA} health=ok rollback_tag=${TS} tentativas=${i}"
    exit 0
  fi
  sleep 3
done

log "[DEPLOY_HEALTH_FAILED] sha=${REMOTE_SHA} rollback_tag=${TS} — health check falhou apos 60x3s"
docker compose logs --tail=40 pcb_api pcb_web || true
exit 1

# CD pull-based ativo via systemd timer pcb-deploy (a cada 5 min).