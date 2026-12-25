# NAU Engine

[Create a NAU controller](https://github.com/pedromagalhaes/nau-controller-template) · [Installation and upgrades](docs/platform.md)

NAU is a software delivery demo. The requests are fictional. The code changes, checks, pull requests and recorded costs are real.

[Explore the project site](https://pedromagalhaes.github.io/nau-web/) · [Architecture and roadmap](docs/proposal.md)

This repository holds the delivery pipeline: workflows, scripts and risk policies. The code it changes lives in [nau-web](https://github.com/pedromagalhaes/nau-web), [nau-lib-ui](https://github.com/pedromagalhaes/nau-lib-ui) and [nau-lib-core](https://github.com/pedromagalhaes/nau-lib-core).

## Entry points

| Entry point | What happens today | Where it stops |
|---|---|---|
| [Jira Cloud](docs/jira-intake.md) | Moving a request from **To Do** to **Ready for AI** starts a [read-only workflow](.github/workflows/jira-intake.yml). | For a fresh, approved transition with an explicit target, Actions prepares a prompt and checks the selected repository at a pinned commit. No agent runs and no PR opens. |
| [Jira target delivery](docs/jira-delivery.md) | The owner manually checks App access or selects a freshly approved transition for delivery. | Access is the default. Delivery requires a separate approval variable. It can open a PR in one selected NAU repository. |

Each target declares its [stack profile](docs/stack-profiles.md) in `nau.config.yml`. The [controller configuration](nau.platform.yml) approves Vue for the three current targets. See [setting up a client](docs/platform.md) for the GitHub, Jira, agent, budget and repository settings. React profiles use the same Node.js and pnpm runner and are covered by fixtures. Automatic discovery for **Not sure** is planned.

The [agent profiles](docs/agent-profiles.md) default to Codex with OpenAI. Claude Code is available explicitly with its own provider proxy and approval.

## How a Jira request becomes a pull request

1. A requester describes a fictional change in the Jira form and picks a repository.
2. The approver moves it to **Ready for AI**. The owner then authorizes that exact transition for one paid run.
3. **The agent works in a sealed container**: no credentials, no internet, only a proxy to the model that holds the API key and caps spending.
4. **A deterministic gate** (plain code, no AI) reads the change and assigns a risk level from R0 (copy or design tokens only) to R3 (forbidden: workflows, config, dependencies, new external scripts, symlinks). R3 is blocked outright.
5. **The target's checks run** on the change in a separate job, with the browser tests taken from the base revision.
6. **A pull request opens in the target repository** for R0 and R1, or a draft for R2. Nothing opens for R3, failed checks, questions or out-of-scope requests.
7. **The repository owner reviews the proposal.** App-authored PRs need passing checks and the owner's approval on the latest commit. The agent cannot approve or merge.

The first Jira ticket, [NAU-4](https://github.com/pedromagalhaes/nau-web/pull/4), changed the `nau-web` homepage headline in both languages for USD 0.01 with `claude-haiku-5-5`.

## How the delivery jobs are separated

The pipeline treats generated code as untrusted. The agent container and checks run separately from the gate and publisher.

| Job | Runs agent code | Credentials | What it does |
|---|---|---|---|
| Access | No | Short-lived GitHub App token | Checks the App installation, the target's main revision and the single-use approval |
| Agent | Yes | None | Runs the selected agent on an internal network and collects the patch and structured decision |
| Gate | No | Read only | Applies the patch to a clean checkout and runs [scripts/gate.ts](scripts/gate.ts) with the [shared policy](policy/policy.json) and the [stack profile](docs/stack-profiles.md) |
| Checks | Yes | None | The target's own checks |
| Publish | No | GitHub App | Rechecks the approval, pushes a new branch, opens the PR and records the run |

The proxy meters model usage against a per-run budget. Claude Code also has a CLI budget. Configure account limits separately. An in-flight request can exceed the estimate.

### Known limits

- This public pilot accepts only fictional tickets. Confirm `public_demo` before paid delivery. The [pre-upload policy](docs/jira-delivery.md#boundaries-and-results) blocks R3 patches but cannot identify all private content.
- One ticket is too few to estimate a success rate.
- **The checks job runs agent code**, which could tamper with later steps of that job. The gate and the separate required PR checks limit the damage, but those green ticks are not proof on their own.
- Ticket text can contain malicious instructions. Isolation, policy checks and human review reduce this risk.
- **Not built yet:** target discovery, Jira status updates, a preview link for each PR and before/after screenshots.
- **One agent per attempt.** Codex has offline coverage. A live provider comparison remains planned.

## History

The pipeline started on a fictional festival landing page in this repository, driven by GitHub Issues. Those tickets were merged for USD 0.01 to 0.18 each, and their run records still appear on the project site. The site and the Issues workflow were retired once a Jira ticket reached `nau-web`. The [last revision with the festival](https://github.com/pedromagalhaes/ai-delivery-sandbox/tree/865f7b6b048957840f6828dc8b38246442a5556d) keeps the original code.

## Jira workflow profiles

The [NAU workflow profile](docs/platform.md#workflow-profiles) configures the
human approval transition. Run `node scripts/platform-cli.ts workflow` to
preview event mappings and QA preferences offline. Inspect a recorded Jira
delivery with `node scripts/platform-cli.ts events <run-id>` to check
[merge and deployment evidence](docs/platform.md#delivery-events) on GitHub.
The [manual sync workflow](docs/platform.md#jira-sync) previews a verified
handoff. NAU uses assisted mode for manually confirmed comments only. Jira writes require a protected identity,
an enabled profile and explicit operator confirmation.

## Work on the pipeline

```sh
nvm use
corepack enable
pnpm install --frozen-lockfile
pnpm lint
pnpm format:check
pnpm type-check
pnpm test
```

For a quick offline check, run `pnpm test:delivery`. It exercises Jira input,
baseline polling, approval, requirements and risk decisions with fixtures.
Use `pnpm test:watch baseline.spec` for just the automatic start conditions.
Neither command dispatches a workflow or tests live model behaviour.
Run all checks above before submitting changes.

## Setup

| What | Where |
|---|---|
| GitHub App with Contents and Pull requests (read and write), installed on this repository and the approved targets | GitHub settings |
| `AI_AGENT_APP_CLIENT_ID`, `AI_AGENT_APP_SLUG` | Repository variables |
| `AI_AGENT_APP_PRIVATE_KEY`, `ANTHROPIC_API_KEY` and optionally `OPENAI_API_KEY` for Codex | Repository secrets |
| Jira variables and secrets | See [Jira intake](docs/jira-intake.md) |
| Risk labels in each target | `scripts/setup-labels.sh <owner/repo>`, restricted to the owner's NAU repositories |
| Target branch rules require CI and [owner approval](docs/proposal.md#review-and-release). Keep the App off all bypass lists. | Repository rules |

[Jira intake](docs/jira-intake.md) runs without a model. [Manual Jira delivery](docs/jira-delivery.md) uses the App and model credentials with a separate approval.
