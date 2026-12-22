#!/usr/bin/env bash
set -euo pipefail

[[ "$JIRA_KEY" =~ ^NAU-[1-9][0-9]{0,9}$ && "$CHANGE_ID" =~ ^[0-9]+$ ]]
[[ "$GITHUB_REPOSITORY" == pedromagalhaes/ai-delivery-sandbox ]]
case "$AGENT_TARGET" in
  nau-web|nau-lib-ui|nau-lib-core) ;;
  *) exit 2 ;;
esac
repo="pedromagalhaes/$AGENT_TARGET"
branch="ai/jira-$JIRA_KEY-$CHANGE_ID"
record="$RUNNER_TEMP/run.json"
level="$(jq -er .risk "$record")"
[[ "$level" =~ ^R[012]$ ]]
[[ "$(git rev-parse HEAD)" == "$BASE_SHA" ]]
git apply --whitespace=nowarn --index --binary "$RUNNER_TEMP/patch/changes.patch" 2>/dev/null
[[ "$(git write-tree)" == "$CHECKED_TREE" ]]
[[ "$(gh api "repos/$repo/git/ref/heads/main" --jq .object.sha)" == "$BASE_SHA" ]]
[[ -z "$(git ls-remote --heads origin "refs/heads/$branch")" ]]
git config user.name "$BOT_NAME"
git config user.email "$BOT_EMAIL"
title="$JIRA_KEY change for $AGENT_TARGET"
git commit -q -m "$title"
[[ "$(git rev-parse 'HEAD^{tree}')" == "$CHECKED_TREE" ]]
git -c credential.helper= -c 'credential.helper=!gh auth git-credential' push origin "HEAD:refs/heads/$branch"
set --
if [[ "$level" == R2 ]]; then set -- --draft; fi
url="$(gh pr create --repo "$repo" --base main --head "$branch" --title "$title" \
  --body "Review the proposed change for $JIRA_KEY. Risk $level. [Checks]($(jq -r .runUrl "$record"))" \
  --label "risk:$level" "$@")"
number="${url##*/}"
[[ "$number" =~ ^[1-9][0-9]*$ && "$url" == "https://github.com/$repo/pull/$number" ]]
jq --arg url "$url" --argjson number "$number" '.prUrl=$url | .prNumber=$number' "$record" > "$record.tmp"
mv "$record.tmp" "$record"
echo "PR $url" >> "$GITHUB_STEP_SUMMARY"
