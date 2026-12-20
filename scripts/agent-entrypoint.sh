#!/usr/bin/env bash
# Runs inside the agent container: no network except the model proxy, no credentials.
set -euo pipefail

mkdir -p "$HOME"

exec /opt/agent-cli/node_modules/.bin/claude -p "$(cat /opt/prompt.md)" \
  --model "$AGENT_MODEL" \
  --permission-mode dontAsk \
  --allowedTools Read Glob Grep Edit Write \
    "Bash(pnpm lint)" "Bash(pnpm lint-fix)" "Bash(pnpm format)" "Bash(pnpm format:check)" \
    "Bash(pnpm type-check)" "Bash(pnpm test)" "Bash(pnpm test *)" "Bash(pnpm build)" \
  --disallowedTools WebFetch WebSearch \
  --max-budget-usd "$AGENT_MAX_BUDGET_USD" \
  --output-format json
