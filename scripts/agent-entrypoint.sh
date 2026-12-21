#!/usr/bin/env bash
# Runs inside the agent container: no network except the model proxy, no credentials.
set -euo pipefail

mkdir -p "$HOME"

if [[ -n "${AGENT_TARGET:-}" ]]; then
  mapfile -t commands < /opt/agent-commands
  (( ${#commands[@]} > 0 )) || exit 2
  tools=()
  for command in "${commands[@]}"; do
    [[ "$command" =~ ^pnpm\ [a-z:-]+$ ]] || exit 2
    tools+=("Bash($command)")
  done
else
  tools=("Bash(pnpm lint)" "Bash(pnpm lint-fix)" "Bash(pnpm format)" "Bash(pnpm format:check)"
    "Bash(pnpm type-check)" "Bash(pnpm test)" "Bash(pnpm test *)" "Bash(pnpm build)")
fi

exec /opt/agent-cli/node_modules/.bin/claude -p "$(cat /opt/prompt.md)" \
  --model "$AGENT_MODEL" \
  --permission-mode dontAsk \
  --allowedTools Read Glob Grep Edit Write "${tools[@]}" \
  --disallowedTools WebFetch WebSearch \
  --max-budget-usd "$AGENT_MAX_BUDGET_USD" \
  --output-format json
