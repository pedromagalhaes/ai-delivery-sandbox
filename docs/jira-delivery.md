# Manual Jira delivery

[Jira intake](jira-intake.md) remains read-only. Moving a ticket to Ready for AI
does not start a model. [Jira target delivery](../.github/workflows/jira-delivery.yml)
is a separate owner dispatch on the sandbox main branch. Use fictional data only.

## Prepare the App

1. Open [installed GitHub Apps](https://github.com/settings/installations) and
   configure `nau-delivery-agent`. Select only the sandbox and the approved
   target, initially `nau-web`. Keep the sandbox selected for the run log.
2. The delivery token requests Contents and Pull requests with write access
   for those two repositories. Metadata is read-only. The App no longer needs
   Issues access. Do not grant administration,
   workflows or bypass access. Keep the existing App and model secrets in the
   sandbox only. Keep main protected with required checks and a human review.
3. Ensure the target has `risk:R0` through `risk:R3`. The owner can use
   `bash scripts/setup-labels.sh pedromagalhaes/nau-web` to provision them.
   For a library, first review and apply the [release tag ruleset](../policy/library-release-tags.json)
   to that library. It limits creation, update and deletion of v* tags to
   repository administrators. Confirm the App cannot bypass it before adding
   the library to the installation. Use the same label script with the library
   repository. No library settings are applied by the workflow.
4. In the sandbox Actions tab select **Jira target delivery** on **main**.
   Choose **access** and the target. Leave both Jira fields blank. This mode
   mints a short-lived token and reads the installation scope, branch protection
   flag, run-log branch and labels. It does not test a push, inspect bypass
   rules, read Jira, claim a ticket or call the model.

## Authorize one paid attempt

Leave the sandbox Actions variable `JIRA_DELIVERY_APPROVAL` unset for access
checks. The following steps are only for an explicitly approved paid run.

1. Review the request and its target. The configured Jira approver makes a
   fresh **To Do** to **Ready for AI** transition. Check the baseline job.
   Read the numeric change ID from the receipt `jira-dry-run-NAU-4-<id>`.
2. Set `JIRA_DELIVERY_APPROVAL` to `NAU-4:<id>:nau-web` with that exact ID.
   Dispatch **deliver** with the same key, ID and target. The CLI and proxy
   are configured for Haiku with a USD 1 budget each for the same run.
   Metering can lag an in-flight request.
3. The workflow checks the latest status transition, actor and unchanged
   timestamp. It creates `approvals/<key>-<id>.json` on the sandbox run-log
   branch without supplying an update SHA. Only HTTP 201 permits the next job.
   A failed attempt consumes that approval. Never delete or reuse the claim.
4. The workflow checks the same approval and target main SHA before the
   agent and before PR creation. The 15-minute window applies at each check.
   If a check fails, inspect the run and request a new transition. Re-running
   a workflow attempt cannot start delivery. Clear the variable after the run.

## Boundaries and results

The sandbox supplies the scripts, policy and commands. The pinned checkout
loses its Git directory before the isolated dependency install. The agent
receives a read-only prompt and command list. Jira credentials and the App
token never enter its container. Only the proxy holds the model key.

Only the patch crosses jobs as a one-day artifact. Explicit decision and
numeric metrics travel as job outputs. The patch can contain generated text,
so keep private details out of the demo. Independent jobs apply the same
artifact ID and compare the gated Git tree. Browser tests use the base
revision. Library checks include `verify:dist`.

R0 and R1 can open a review PR. R2 opens a draft only after successful checks.
R3, failed or missing checks, clarification and out-of-scope decisions open
no PR. Publication refuses an existing `ai/jira-<key>-<id>` branch. It never
force-pushes, merges, edits a GitHub issue or changes Jira. If a push succeeds
but PR creation fails, inspect the branch manually.

The site reads the public delivery record from `run-log/runs` using the Jira
key, target, PR number and operational metadata. The title, description,
criteria, free-text result and prompt stay out of the record. Infrastructure
failures before publication may leave only the approval claim and Actions logs.

## After a proposal opens

The [target review rules](proposal.md#review-and-release) require owner
approval of the App's latest commit. Check the acceptance criteria, risk
classification, diff and CI results before approving. Merging a library
change leaves the website on its pinned versions. Jira status write-back
and automatic release coordination are outside this workflow.
