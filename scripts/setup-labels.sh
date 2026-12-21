#!/usr/bin/env bash
# Creates or updates the risk labels in a delivery target. Usage: scripts/setup-labels.sh <owner/repo>
set -euo pipefail

REPO="${1:-}"
case "$REPO" in
  pedromagalhaes/nau-web|pedromagalhaes/nau-lib-ui|pedromagalhaes/nau-lib-core) ;;
  *) echo "Unknown repository" >&2; exit 2 ;;
esac
[[ "$(gh api user --jq .login)" == pedromagalhaes ]] || exit 2

label() { gh label create "$1" --repo "$REPO" --color "$2" --description "$3" --force; }

label "risk:R0" "c2e0c6" "Content or design token change only"
label "risk:R1" "bfd4f2" "Small change in allowed code"
label "risk:R2" "f9d0c4" "Larger change requiring developer triage"
label "risk:R3" "b60205" "Forbidden area - blocked"
