#!/usr/bin/env bash
# Starts the model proxy and runs the agent in a container that can reach only that proxy.
# Usage: run-agent.sh <work-dir> <out-dir>; needs the selected provider key, AGENT_MODEL, AGENT_MAX_BUDGET_USD, TRUSTED,
# AGENT_CLI_DIR, PNPM_DIR, PROMPT_FILE and AGENT_TARGET with its command list in $RUNNER_TEMP/agent-commands.
set -euo pipefail

WORK="$(cd "$1" && pwd)"
OUT="$(mkdir -p "$2" && cd "$2" && pwd)"
IMAGE="node:$(cat "$TRUSTED/.nvmrc")-bookworm-slim"
NET="agent-net-$$"
[[ -n "${AGENT_TARGET:-}" && -s "$RUNNER_TEMP/agent-commands" ]] || exit 2
# Repository variables pasted from elsewhere can carry a trailing newline.
AGENT_MODEL="$(printf '%s' "$AGENT_MODEL" | tr -d '[:space:]')"
export AGENT_MODEL

cleanup() {
  [[ -n "${FOLLOW:-}" ]] && kill "$FOLLOW" 2>/dev/null
  docker rm -f agent >/dev/null 2>&1 || true
  docker logs model-proxy > "$OUT/proxy-log.jsonl" 2>&1 || true
  docker rm -f model-proxy >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker pull --quiet "$IMAGE" >/dev/null
# An internal network has no route out; only the proxy is also on the default bridge.
docker network create --internal "$NET" >/dev/null

case "${AGENT_PROFILE:?}" in
  claude-code)
    PROXY_CLI=model-proxy-cli.ts
    KEY_NAME=ANTHROPIC_API_KEY
    ENTRY=/opt/nau/agent-entrypoint.sh
    OPTIONS=(
      --volume "$TRUSTED/scripts/agent-entrypoint.sh:$ENTRY:ro"
      --env ANTHROPIC_BASE_URL=http://model-proxy:8080
      --env ANTHROPIC_API_KEY=placeholder-the-proxy-adds-the-real-key
      --env ANTHROPIC_SMALL_FAST_MODEL="$AGENT_MODEL"
      --env ANTHROPIC_DEFAULT_HAIKU_MODEL="$AGENT_MODEL"
      --env CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1
    )
    ;;
  codex)
    PROXY_CLI=codex-proxy-cli.ts
    KEY_NAME=OPENAI_API_KEY
    ENTRY=/opt/nau/codex-entrypoint.sh
    OPTIONS=(--env CODEX_DISABLE_UPDATE_CHECK=1)
    for file in codex-entrypoint.sh codex.toml codex-tools.ts workspace-tools.ts result-schema.json; do
      OPTIONS+=(--volume "$TRUSTED/scripts/$file:/opt/nau/$file:ro")
    done
    ;;
  *) exit 2 ;;
esac
PROXY_MAX_USD="${AGENT_PROXY_MAX_USD:-$AGENT_MAX_BUDGET_USD}"
[[ "$PROXY_MAX_USD" == "$AGENT_MAX_BUDGET_USD" ]] || exit 2

docker run --detach --name model-proxy --network bridge \
  --env "$KEY_NAME" \
  --env ALLOWED_MODELS="$AGENT_MODEL" \
  --env MAX_REQUESTS="${AGENT_MAX_REQUESTS:-400}" \
  --env MAX_USD="$PROXY_MAX_USD" \
  --volume "$TRUSTED/nau.platform.yml:/nau.platform.yml:ro" \
  --volume "$TRUSTED/scripts:/proxy:ro" \
  --user node --read-only --cap-drop ALL --security-opt no-new-privileges \
  "$IMAGE" node "/proxy/$PROXY_CLI" >/dev/null
docker network connect --alias model-proxy "$NET" model-proxy

for _ in $(seq 1 30); do
  docker logs model-proxy 2>&1 | grep -q '"listening"' && break
  sleep 1
done

# Model requests show up live in the job log; the agent's own output only arrives at the end.
docker logs --follow model-proxy 2>&1 | sed -u 's/^/proxy: /' &
FOLLOW=$!

docker logs model-proxy 2>&1 | grep -q '"listening"' || exit 2
STARTED="$(node -p 'Date.now()')"
set +e
timeout --kill-after=30s "${AGENT_TIMEOUT:-15m}" docker run --rm --init --name agent --network "$NET" \
  --user "$(id -u):$(id -g)" \
  --cap-drop ALL --security-opt no-new-privileges \
  --pids-limit 1024 --memory 6g --cpus 2 \
  --volume "$WORK:/work" --workdir /work \
  --volume "$AGENT_CLI_DIR:/opt/agent-cli:ro" \
  --volume "$PNPM_DIR:/opt/pnpm:ro" \
  --volume "$PROMPT_FILE:/opt/prompt.md:ro" \
  --env HOME=/tmp/home --env CI=true \
  --env pnpm_config_verify_deps_before_run=false \
  "${OPTIONS[@]}" \
  --env DISABLE_TELEMETRY=1 --env DISABLE_ERROR_REPORTING=1 --env DISABLE_AUTOUPDATER=1 \
  --env PATH=/opt/pnpm/node_modules/.bin:/usr/local/bin:/usr/bin:/bin \
  --env AGENT_MODEL --env AGENT_MAX_BUDGET_USD \
  --env AGENT_TARGET --volume "$RUNNER_TEMP/agent-commands:/opt/agent-commands:ro" \
  "$IMAGE" bash "$ENTRY" > "$OUT/agent-run.json" 2> "$OUT/agent.log"
CODE=$?
set -e
echo "$(( $(node -p 'Date.now()') - STARTED ))" > "$OUT/duration-ms"
if [[ $CODE -eq 124 || $CODE -eq 137 ]]; then
  echo "Agent stopped after ${AGENT_TIMEOUT:-15m}" | tee -a "$OUT/agent.log"
fi

echo "Agent exited with $CODE"
exit "$CODE"
