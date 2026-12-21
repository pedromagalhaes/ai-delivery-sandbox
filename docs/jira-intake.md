# Jira intake pilot

The [read-only workflow](../.github/workflows/jira-intake.yml) accepts a ticket key
through GitHub Actions. It reads the ticket directly from Jira Cloud REST v3,
checks the returned key and project, resolves the three custom fields by name
and converts paragraphs and lists to plain text. The normalized ticket stays
in memory. Logs show only the allowed target and criteria line count on success.
Use fictional tickets only. Dispatch inputs may be visible on GitHub.

This workflow cannot start the agent, change Jira, create a PR or append to
the public run log. The GitHub Issues pipeline remains independent.

## Manual check

1. After review and merge to main, set the Actions variable `JIRA_CLOUD_ID`
   to the site's UUID. Configure `JIRA_EMAIL` and `JIRA_API_TOKEN` as Actions
   secrets. Use a short-lived [scoped Jira API token](https://support.atlassian.com/atlassian-account/docs/manage-api-tokens-for-your-atlassian-account/)
   with read access to issues (`read:jira-work`) and an account that can browse
   NAU. Keep credentials out of workflow inputs, tickets and logs.
2. Run **Jira intake (read only)** on main with `issue_key` set to `NAU-4`
   and `mode` set to `preview`. The ticket can stay in To Do.
3. For the sample form expect `nau-web` and four criteria lines. A 403 or
   404 warrants checking the site, scopes, issue visibility and key. If a
   field fails validation, verify the form's exact field names and types.
   Request type and Target repository are single selects. Acceptance criteria
   is multiline text. Duplicate field names fail closed. An empty target or
   Not sure leaves the ticket unassigned.

## Jira Automation

Keep the rule disabled until the manual check succeeds. Review who can edit
the rule before adding authentication. A fine-grained GitHub token with
Actions write can affect other workflows in the selected repository.
Limit it to this repository, use a short expiry and hide the authorization
header. Skip direct dispatch if the editors are not trusted.

For the NAU transition from To Do to Ready for AI, send a POST to
`https://api.github.com/repos/OWNER/ai-delivery-sandbox/actions/workflows/jira-intake.yml/dispatches`.
Replace OWNER with the repository owner. Set Content-Type to application/json,
Accept to application/vnd.github+json and use Bearer authentication in the
hidden Authorization header. Choose Custom data for the body.

```json
{
  "ref": "main",
  "inputs": {
    "issue_key": "{{issue.key}}",
    "mode": "transition"
  }
}
```

Check the [dispatch request](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event)
in the Jira audit log and the resulting run in Actions separately. A successful
dispatch only means GitHub accepted the request. The workflow rechecks the
current status and rejects tickets that have left Ready for AI.

## Boundary before execution

Transition mode checks current state only. It does not authenticate the
transition author or bind approval to a particular revision. Before connecting
the delivery jobs, check the transition history and author, reject later edits,
deduplicate approvals, require a known target and apply its sandbox policy.
Keep Jira credentials out of the agent and checks jobs.
