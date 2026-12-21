#!/usr/bin/env bash
# Creates or updates the labels the AI delivery pipeline uses. Run once: scripts/setup-labels.sh
set -euo pipefail

REPO="${1:-pedromagalhaes/ai-delivery-sandbox}"
case "$REPO" in
  pedromagalhaes/ai-delivery-sandbox|pedromagalhaes/nau-web|pedromagalhaes/nau-lib-ui|pedromagalhaes/nau-lib-core) ;;
  *) echo "Unknown repository" >&2; exit 2 ;;
esac
[[ "$(gh api user --jq .login)" == pedromagalhaes ]] || exit 2

label() { gh label create "$1" --repo "$REPO" --color "$2" --description "$3" --force; }

if [[ "$REPO" == pedromagalhaes/ai-delivery-sandbox ]]; then
  label "ai-pilot" "5319e7" "Start the AI agent on this issue (maintainers only)"
  label "type:change-request" "c5def5" "Change request from the issue form"
  label "status:implementing" "fbca04" "The agent is working on it"
  label "status:needs-info" "d93f0b" "The agent asked the requester for more information"
  label "status:blocked" "b60205" "Out of scope or blocked by policy - a developer must pick it up"
  label "status:failed" "000000" "The agent run failed"
  label "status:needs-triage" "e99695" "Draft PR: risk R2 or failing checks"
  label "status:awaiting-review" "0e8a16" "PR ready for review"
fi
label "risk:R0" "c2e0c6" "Content or design token change only"
label "risk:R1" "bfd4f2" "Small change in allowed code"
label "risk:R2" "f9d0c4" "Larger change requiring developer triage"
label "risk:R3" "b60205" "Forbidden area - blocked"
