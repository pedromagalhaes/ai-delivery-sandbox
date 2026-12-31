# Manual Jira delivery

These examples use the [NAU platform defaults](platform.md). For another installation, substitute its operator, branch, project key, status names, App and target. The target input is an exact registered name. The controller rejects unknown targets before requesting App access.

[Jira intake](jira-intake.md) remains read-only. Moving a ticket to Ready for AI
does not start a model. [Jira target delivery](../.github/workflows/jira-delivery.yml)
is a separate owner dispatch on the sandbox main branch. Use fictional data only.

Check the [stack profile](stack-profiles.md) against the target before dispatch. A missing or mismatched declaration blocks access and delivery before a claim.

## AI Requirements Analysis

Only a paid delivery with a valid approval and a reserved revision runs
analysis. A separate container receives the ticket and an empty read-only
workspace. The selected agent extracts the goal, constraints, testable
criteria and verification suggestions from natural language or legacy fields.
The runner validates the result before mounting project files.

| Decision | Effect |
|---|---|
| `ready` | Require a non-empty criterion and no questions. Start implementation with the original ticket and untrusted analysis. |
| `needs_info` | Require a reason and questions. Stop before editing. Clarify the ticket and renew approval. |
| `out_of_scope` | Require a reason. Stop before editing. |

Malformed output fails closed. Analysis cannot select another repository,
approve work or set risk. Both phases share one proxy, one request and cost
budget and a combined 15-minute timeout. Analysis consumes part of that budget.
Only the decision and bounded reasons are public, never the detailed analysis
or questions. The workflow does not post comments to Jira.

If analysis stops, look for a JSON diagnostic with phase `analysis` in
the sealed agent step. The category identifies the first failed check.
For example, `ready_missing_criteria` means the model returned no testable
criteria with its ready decision. A ticket without a separate criteria
field can still be valid. `read_prompt` and `write_prompt` indicate runner
file operations. No response text, paths or exception messages are logged
by the validator. A failure never starts implementation or retries the model.

## Verify the target revision

The controller uses the job's built-in GitHub token with `contents: read`
to look up the configured branch of a public target. Only the pin, claim,
prepare and pre-publication recheck steps receive it as `GITHUB_TOKEN`.
The claim writer stays separate. The sealed agent receives neither token.
A missing token, redirect, failed lookup, malformed ref or changed commit
stops delivery. There is no anonymous retry. HTTP 429 and HTTP 403 with
zero remaining requests are marked as rate limited. A 403 alone does
not establish the cause. Private targets remain unsupported.

## Prepare the App

1. Open [installed GitHub Apps](https://github.com/settings/installations) and
   configure `nau-delivery-agent`. Select only the sandbox and the approved
   target, initially `nau-web`. Keep the sandbox selected for the run log.
2. The access check requests read-only Contents and Pull requests on both
   repositories. The claim and run record each use a separate sandbox-only
   Contents writer. Only a publishable result requests Contents and Pull
   requests write access on the selected target. The App no longer needs
   Issues access. Do not grant administration,
   workflows or exceptions to main or tag rules. Only the update rule on
   `run-log` permits this App to write. Keep the existing App and model secrets in the
   sandbox only. Keep main protected with required checks and a human review.
3. Ensure the target has `risk:R0` through `risk:R3`. The owner can use
   `bash scripts/setup-labels.sh pedromagalhaes/nau-web` to provision them.
   For a library, apply both the [creation rule](../policy/library-release-creators.json)
   and [immutability rule](../policy/library-release-tags.json). Only repository
   administrators can create v* tags. Nobody can move or delete them under
   the active rules. Confirm the App has no exception before adding
   the library to the installation. Use the same label script with the library
   repository. No library settings are applied by the workflow.
4. In the sandbox Actions tab select **Jira target delivery** on **main**.
   Choose **access** and the target. Leave both Jira fields blank. This mode
   mints a short-lived token and reads the installation scope, branch protection
   flag, run-log branch and labels. It does not test a push, inspect bypass
   rules, read Jira, claim a ticket or call the model.

## Authorize one paid attempt

### Start validation and delivery together

After the human Jira transition, the configured operator can start a single
public Codex delivery from the controller root with Node and GitHub CLI.
Review the ticket and target first. The last argument explicitly confirms
the public scope and paid delivery. Use the exact configured USD ceiling
with two decimals. Run only from a trusted checkout matching the default branch.

```sh
node scripts/start-delivery.ts KEY-123 target-repo gpt-5.4-mini 0.25 --confirm-public-delivery
```

Keep the process running. It monitors the exact intake run every five seconds,
checks the receipt and baseline, creates the temporary authorization without
overwriting an existing one and dispatches once. The existing workflow still
checks the actor, revision, 15-minute window and single-use claim. Jira alone
cannot trigger spending. No workflow permissions change.

The baseline job name carries the original Jira deadline in Unix milliseconds.
Both the launcher and the delivery workflow check it against the pinned target
and transition. Update intake, delivery and the launcher together. Older
receipts without a deadline cannot start a delivery.

If validation finishes too late, the launcher stops before dispatch. If the
deadline passes while Actions still reports a queued delivery with zero jobs,
the launcher stops waiting and removes its matching authorization. The run
may still appear in Actions. Check its final status before requesting a fresh
human transition. No automatic retry occurs. Once jobs appear, the workflow
enforces the original start and publication windows.

The command waits for delivery and removes its matching authorization on exit
from the delivery step. If interrupted or a network request fails, inspect the
run and approval variable before retrying. Never reuse a claimed approval.
Check the run record for the actual outcome even when the workflow succeeded.

### Separate manual steps

Leave the sandbox Actions variable `JIRA_DELIVERY_APPROVAL` unset for access
checks. The following steps are only for an explicitly approved paid run.

1. Review the request and its target. The configured Jira approver makes a
   fresh **To Do** to **Ready for AI** transition. Wait for the intake receipt.
   Read the numeric change ID from the receipt `jira-dry-run-NAU-4-<id>`.
2. Select the [agent profile](agent-profiles.md). Set `JIRA_DELIVERY_APPROVAL`
   to `NAU-4:<id>:nau-web:codex` for the default Codex profile or
   `NAU-4:<id>:nau-web` for explicit Claude Code with that exact ID.
   Dispatch **deliver** with the same key, ID and target. Confirm `public_demo`
   only for fictional requests whose changes may be disclosed publicly.
   Dispatch as soon as the receipt exists, even while the baseline runs.
   The access job polls GitHub every 10 seconds for up to 12 minutes using
   read-only Actions metadata. It requires a unique receipt and successful
   first intake attempt on the same controller commit, ticket transition,
   target and target commit. A skipped baseline cannot authorize delivery.
   The wait uses runner time and counts towards the original 15-minute
   approval window. It does not reserve the approval or call the model.
   Access-only dispatches do not wait. Jira alone never starts a paid run.
   The workflow checks public scope before reserving the approval. The proxy uses a
   configured per-run budget (USD 1 for NAU). Claude Code also applies its own CLI limit.
   Metering can lag an in-flight request.
3. The workflow checks the latest status transition, actor and unchanged
   timestamp. It creates `approvals/<key>-<id>.json` on the sandbox run-log
   branch without supplying an update SHA. Only HTTP 201 permits the next job.
   A failed attempt consumes that approval. Never delete or reuse the claim.
4. The workflow checks the same approval and target main SHA before the
   agent and before PR creation. Reservation and agent preparation each
   require a transition at most 15 minutes old. Only a successful reservation
   emits a receipt from the trusted access job. Publication must start its
   final authorization check within 30 minutes of reservation, including
   queue and test time. The receipt belongs to the same workflow run, target
   commit, ticket revision, transition and agent. The controller checks
   that the transition was fresh at reservation and still matches Jira,
   including the configured approver. A missing receipt fails closed.
   The separate 15-minute agent runtime and spending limits are unchanged.
   If a check fails, inspect the run and request a new transition. Re-running
   a workflow attempt cannot start delivery. Clear the variable after the run.

## Diagnosing a failed Codex phase

Check the sealed agent step for the phase, exit code and diagnostic category.
The runner inspects only the last 64 KiB of local output. Categories inferred
from CLI events are hints. An unknown category or missing log does not
permit a retry. The original failure still stops delivery.

The proxy reports each local refusal category once per run with its HTTP
status. A `budget_reservation` refusal means the remaining budget could not
cover the conservative input estimate and minimum output allowance. That
request never reached the provider. Only metered requests count towards
cost. Do not upload the agent log or request bodies for debugging.

When the Codex step or result processing fails, inspect the job summary
and the seven-day `codex-interruption` artifact. Confirmed spend covers only
the verified prefix of completed requests. The whole claim stays reserved,
including the confirmed amount. Missing evidence never releases funds.
Cancellation or a lost runner can prevent collection.

A technical interruption during implementation can leave a review candidate.
The runner collects a nonempty diff from the original workspace and checks
the staged index before allowing a one-day `review-only-patch` artifact for
R0 through R2. Inspect the independent gate and test results before review.
A refusal, invalid accounting or failed analysis cannot qualify. The agent
job remains failed. The candidate cannot trigger publication or Jira sync.
Never rerun the workflow to retrieve a lost workspace.

## Boundaries and results

The sandbox supplies the scripts, policy and commands. The pinned checkout
loses its Git directory before the isolated dependency install. The agent
receives a read-only prompt and command list. Jira credentials and the App
token never enter its container. Only the proxy holds the model key.

The first policy check runs against the staged index before upload. A blocked
change records R3 without uploading its patch. Empty or invalid verdicts
stop delivery. For R3, the public run record includes `blockedPhase` (either
`preflight` before upload or `gate` after applying the patch) and `blockedRules`.
The Actions log prints the risk and the same fixed rule codes. The full
verdict, including paths and matching lines, stays on the runner.

| Code | Blocking rule under the current target policy |
| --- | --- |
| `forbidden_path` | Explicitly protected path, including a rename source |
| `unlisted_path` | Path outside the target allowlist |
| `special_file` | Symlink or submodule |
| `protected_line` | Security control added or removed |
| `external_resource` | External resource pattern on one added line |
| `external_resource_multiline` | External resource pattern across added lines |

A change can trigger several rules. Only R3 matches are recorded, once per
code in fixed order. Size and weakened-test rules currently raise R2.
Earlier records without these fields cannot identify the triggering rule.

Eligible patches cross jobs as one-day artifacts. Treat artifacts, checks,
logs, branch names and PRs as public even when a later check fails. The
risk policy does not classify confidential data. Never submit private Jira
content. A confidential deployment needs private processing and storage.
Independent jobs apply the same
artifact ID and compare the gated Git tree. Browser tests use the base
revision. Library checks include `verify:dist`.

R0 and R1 can open a review PR. R2 opens a draft only after successful checks.
R3, failed or missing checks, clarification and out-of-scope decisions open
no PR. Publication refuses an existing `ai/jira-<key>-<id>` branch. It never
force-pushes, merges, edits a GitHub issue or changes Jira. If a push succeeds
but PR creation fails, inspect the branch manually.

The site reads the public delivery record from `run-log/runs` using the Jira
key, target, PR number and operational metadata. The title, description,
criteria, questions, free-text result and prompt stay out of the record.
`out_of_scope` includes `scopeReason`. For `needs_info`, the runner records
`needsInfoReason` and derives `needsInfoPhase` from the private implementation
prompt created after a validated `ready` decision. The phase is `analysis`
before that point and `implementation` afterwards. A ready analysis does
not guarantee the change is feasible in the repository.

The Actions summary shows a suggested question from a fixed
[catalogue](../scripts/clarification.ts). It describes the selected category,
not the agent's original words. No additional model call is made. Do not infer
a specific question from an older `unspecified` result.

`needsInfoHasQuestion` indicates whether a non-blank private question was
returned. `needsInfoPatch` reports `empty`, `present` or `unknown` from the
runner's patch file. A partial patch is never published for this decision.
For Codex, `needsInfoStop` is set only when the last metered proxy event
reports `budget` or `no_progress`. The former reserves capacity for a final
response and can occur below the spending ceiling. The latter indicates
repeated tool calls. Inspect these signals before asking for a ticket change.
Neither establishes what the agent wanted to ask. Older records may omit them.

When fewer than 1,024 working tokens fit, the proxy replaces older eligible
source reads of at least 512 serialized bytes with a marker. It retains the
two most recent source reads, ticket, instructions, tool arguments, edits and
check results. Only fingerprints of omitted call/result pairs persist in
memory until the next request in the same proxy. A changed pair or a new
read with a different call ID does not inherit the previous omission.

The proxy reserves uncached input using the compacted request size for both
turns, plus 16 KiB of growth and 2,048 final tokens. Stateless estimates keep
the full next input reservation. Each new request is measured again before
dispatch. If further omissions cannot recover a working turn, the proxy
discards those new omissions and requests a tool-free final response.
Repeated cycles still stop immediately.

Proxy logs report total and carried omissions in `deferredReads` and
`retainedReads`. `nextReserveMicroUsd` is the next-turn allowance, not a
charge. On a budget stop, `workingShortfallMicroUsd` reports the additional
microdollars needed for the minimum working turn after eligible reductions.
On reservation refusal, `reservationShortfallMicroUsd` covers the gap for
the minimum 256-token response. Both gaps round up. No fingerprints or
source text are logged.

The agent runs the commands assigned by the stack profile. For web targets,
the pipeline runs `pnpm test:e2e` separately after the gate. This check is
mandatory for publication. R1 paths in the prompt describe candidates only.
The gate evaluates the actual diff.

### R2 review and scope

The [shared policy](../policy/policy.json) sets review thresholds. More than
five files or more than 150 added and deleted lines raises an otherwise
permitted change to R2. Size alone is no reason to refuse the request.
R2 adds no paths to the target profile. An unlisted file still blocks
the entire patch. Only passing changes can open a draft for developer review.

For example, a filter and a new table column can involve components, a page,
filter logic and adjacent tests. Check whether an existing translated label
and a local typed map satisfy the component API. Verify the complete new
column order and mobile labels while retaining the existing assertions about
unchanged behaviour. Never bypass types, tests or repository boundaries.

| Policy refusal code | Meaning |
|---|---|
| `policy_required_check` | The request requires bypassing a mandatory check. |
| `policy_test_integrity` | The request requires weakening tests. |
| `policy_repository_rule` | Another explicit repository rule forbids the change. |
| `type_contract` | Satisfying the type contract requires a prohibited edit. |
| `locale_contract` | Required translations cannot be provided within scope. |
| `component_api` | The shared component API would need an out-of-scope change. |
| `test_contract` | A protected test expectation must change to reflect the requested behaviour. |
| `policy_conflict` | No more specific refusal code applies. |

| Clarification code | Meaning |
|---|---|
| `missing_criteria` | A required outcome is missing. |
| `conflicting_criteria` | The acceptance criteria contradict each other. |
| `ambiguous_target` | The requested change could apply to several items. |
| `coverage_unclear` | The agent could not establish whether existing tests cover the change. |
| `test_change_required` | The agent identified a necessary test edit that the ticket excludes. |
| `data_source` | The source of a required value is unclear. |
| `group_identity` | Which identifier defines a group? |
| `inclusion_rule` | Which records should count? |
| `calculation_rule` | Which formula, threshold or rounding rule applies? |
| `missing_value` | How should missing data differ from zero? |
| `ordering_rule` | How should groups and ties be ordered? |
| `filter_interaction` | The behaviour of combined filters or reset is unclear. |
| `empty_state` | The expected behaviour for missing data or no results is unclear. |
| `responsive_layout` | The layout on smaller screens needs clarification. |
| `localization` | The intended wording or translation is unclear. |
| `shared_component` | The required behaviour may depend on a shared component's API. |
| `scope_boundary` | A smaller permitted outcome needs to be agreed. |
| `missing_reference` | Required information is available only in an inaccessible reference. |
| `unspecified` | No more specific code is available. |

Both agents use `none` for inapplicable fields. Conflicting reasons invalidate
the result. Codex requires both enums from `scripts/result-schema.json`.
A missing or unusable reason on an otherwise accepted decision becomes
`unspecified`. Older records may omit the field. Neither classification
grants permission to publish a change. Infrastructure
failures before publication may leave only the approval claim and Actions logs.

## After a proposal opens

The [target review rules](proposal.md#review-and-release) require owner
approval of the App's latest commit. Check the acceptance criteria, risk
classification, diff and CI results before approving. Merging a library
change leaves the website on its pinned versions. Jira status write-back
and automatic release coordination are outside this workflow.

## Run history

The delivery App is the only permitted writer on `run-log`. A separate
ruleset prevents deletion and non-fast-forward updates. A normal commit can
still change an existing file, so keep an independent backup and check
that prior approval records are unchanged before restoring service.
Never replay a paid delivery as a recovery test.

## Manual QA validation without a model

This opt-in path opens a real pull request with one reviewed R0 text change.
It uses the same approval, baseline, reservation, risk checks, tests and PR
review as delivery. It skips model credentials, tool installation for agents,
requirements inference and the agent runner. GitHub Actions still runs.
Use only public demo content. The proposed change is defined in
[manual-qa.ts](../scripts/manual-qa.ts). Jira cannot supply a patch or path.

1. With the assisted or qa-handoff profile and QA evidence enabled, create a Task targeting
   `nau-web` with request type `Content update`. Use the exact summary
   **Name the Clear filters button in empty run history results** and the description
   below. Leave the separate acceptance criteria field empty.

   ```text
   Update only the empty results message in Run history in English and European Portuguese.

   Acceptance criteria:
   - EN · No runs match these filters. Select “Clear filters” to see all runs. PT · Nenhuma execução corresponde a estes filtros. Seleciona «Limpar filtros» para ver todas as execuções.
   - Clearing the filters restores the results without changing the controls.
   ```

2. Have the configured human approver review the wording and move the ticket
   from the initial status to the configured approval status. Run Jira intake
   in `transition` mode and check the target and transition ID.
3. Set `JIRA_DELIVERY_APPROVAL` to
   `<key>:<change_id>:nau-web:manual-qa:runs-empty-v2`. Dispatch Jira target
   delivery on the same main revision with `mode=deliver`, `agent=project`,
   `manual_qa=true`, the target, key, change ID and `public_demo=true`.
   Use the original approval window. Clear the approval variable after completion.
   The same transition cannot fund another attempt. The original strings must
   still match in both languages. A changed baseline requires a newly reviewed
   change and approval.
4. Review the two lines and required checks. Only the operator may merge.
   Leave the Jira ticket unchanged. Wait for the latest Pages deployment
   to succeed for this exact merge and checked tree.
5. Follow the [protected sync procedure](platform.md#jira-sync) with
   `delivery_run=manual-qa/<numeric-run-id>`. Preview first. Verify the two
   messages and evidence, then apply with `<key>:<numeric-run-id>-1:deployed`.
   For `qa-handoff`, append the exact `:qa-<readyStatusId>` suffix from preview.
   Both dispatches require environment approval. Only `qa-handoff` moves the
   ticket after checking the published checklist. QA must execute it. A failed readback requires manual inspection
   before another attempt.

For a deployed manual checklist only, the original approval still identifies
the delivery after one renewal. The last three changes must be the PR's
original approval, its reversal and a fresh approval, all by the designated
approver, with only the configured status IDs changing. Any intervening edit
blocks recovery, even if reverted. The ticket must still match the reviewed
scenario. The original claim stays bound to its run and cannot start another delivery.

The controller keeps these records in `manual-qa/` on `run-log` with zero
model cost and a null model. They stay outside the AI run history. The
approved ticket and checked deployment are mandatory even for a preview.

## Restrictions before model use

Read-only intake can report `ticket_validation_only` or
`ticket_delivery_prohibited`. Delivery checks the title, description and
acceptance criteria before claiming approval or calling a model. It recognises
specific English and Portuguese phrases such as "validation only" and "sem
implementação". This check cannot interpret every restriction. Human approval
and all repository checks remain mandatory. If scope changes, update the ticket
and obtain fresh approval for the revised request.

For a scope refusal, inspect `scopePhase` (analysis or implementation) and
`scopeReason`. The agent can distinguish `policy_unlisted_test`,
`policy_baseline_test` and `policy_project_instruction` from the general
`policy_repository_rule`. These codes describe the agent's decision. Confirm
actual policy enforcement separately against the gate result. Keep free-form
ticket text and agent explanations out of public diagnostics.

## Manual reconciliation of an interrupted delivery

Install all seven pinned callers together. On the controller, protect the
`budget-review` environment with the configured human operator as required
reviewer, restrict it to the protected default branch and disable bypass.
The operator must be able to review their own dispatch. Keep the existing
App-only write rules on `run-log`. No provider or Jira secret is required.

1. Check the original delivery run, ticket and approval. Only a completed
   failed first attempt with a positive explicit reservation and no final
   record qualifies. Keep the full hold for missing or ambiguous evidence.
2. Collect private, settled provider evidence covering every request, including
   interrupted requests. Check project, model, UTC interval and attribution.
   A rounded dashboard total alone is insufficient. Keep the original privately
   for audit. Use its SHA-256 digest in lowercase hexadecimal. Never paste the
   file, raw logs, billing identifiers or credentials into Actions.
3. Dispatch **Review delivery budget** on the controller default branch.
   Supply the issue key, original run ID, confirmed positive spend and a
   conservative upper bound for the entire run, both rounded up to integer
   micro-USD (one USD equals 1,000,000 units), and the evidence digest.
   The ceiling must cover confirmed spend and cannot exceed the reservation.
   Escalate discrepancies outside the workflow and retain the hold.
4. Inspect the preview. The operator must independently verify both amounts
   and the digest against the private evidence. The workflow cannot verify
   the invoice. Approve only the `budget-review` deployment with the exact
   confirmation string from the preview as the entire review comment.
   Otherwise reject it. A new dispatch requires a new confirmation.
5. Check the new `reconciliations/<delivery-run>.json` on `run-log` and
   the linked review run ID. The receipt binds the original claim blob,
   base commit, ticket, transition, amounts, evidence digest and operator.
   Git history timestamps the write. The original reservation remains intact.
   A conflicting final record or malformed receipt blocks further delivery.

The cumulative budget counts the full approved ceiling once. For example,
a 250,000-unit ticket with one reconciled 130,000-unit ceiling and no other
charges or holds has 120,000 units available. This process never starts an
agent or renews an approval. A subsequent delivery still needs a fresh human
Jira transition and passes the normal authorization and budget checks.
