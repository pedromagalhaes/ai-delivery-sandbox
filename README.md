# AI Delivery Sandbox

NAU is a software delivery demo. The requests are fictional. The code changes, checks, pull requests and recorded costs are real.

[Explore the project site](https://pedromagalhaes.github.io/nau-web/) · [Open the festival demo](https://pedromagalhaes.github.io/ai-delivery-sandbox/) · [Architecture and roadmap](docs/proposal.md)

## Demo entry points

| Entry point | What happens today | Where it stops |
|---|---|---|
| [Jira Cloud](docs/jira-intake.md) | Moving a request from **To Do** to **Ready for AI** starts a [read-only workflow](.github/workflows/jira-intake.yml). | For a fresh, approved transition with an explicit target, Actions prepares a prompt and checks the selected repository at a pinned commit. No agent runs and no PR opens. |
| [Jira target delivery](docs/jira-delivery.md) | The owner manually checks App access or selects a freshly approved transition for delivery. | Access is the default. Delivery requires a separate approval variable. It can open a PR in one selected NAU repository. |
| [GitHub Issues](.github/ISSUE_TEMPLATE/change-request.yml) | Adding `ai-pilot` to an open issue starts the [delivery workflow](.github/workflows/agent.yml). | The agent can propose a change to Northlight Festival in this repository. A developer reviews the result. |

Jira is the main entry point for the multi-repository demo. Both ticket sources share a ticket adapter and prompt builder. The [target profiles](policy/targets.json) cover `nau-web`, `nau-lib-ui` and `nau-lib-core`. Automatic discovery for **Not sure** is planned. The festival workflow remains independent. The [manual delivery workflow](.github/workflows/jira-delivery.yml) is disabled for paid work unless the owner authorizes a specific transition.

## How a GitHub issue becomes a pull request

1. A requester describes a fictional change using the *Change request* form.
2. A maintainer adds `ai-pilot`. Editing the issue removes the label.
3. **The agent works in a sealed container**: no credentials, no internet, only a proxy to the model that holds the API key and caps spending.
4. **A deterministic gate** (plain code, no AI) reads the change and assigns a risk level from R0 (copy or design tokens only) to R3 (forbidden: workflows, config, dependencies, new external scripts, symlinks). R3 is blocked outright.
5. **The full test suite runs** on the change: lint, type-check, unit tests, build and end-to-end tests.
6. **The result lands where the requester is**: a pull request linked to the issue, questions back to the requester if the request is unclear, or an explanation of why it was blocked.
7. **A developer reviews and merges.** The agent cannot approve or merge, and branch protection requires checks and a review.

A typical run takes 2 to 5 minutes from label to pull request.

## Festival examples

These historical runs illustrate the GitHub Issues path. Costs vary by request and model.

| Ticket | Outcome | Risk | Model cost |
|---|---|---|---|
| FAQ link in the menu does nothing | Correct fix and test, merged (first run, on an earlier single-job pipeline) | R1 | not recorded |
| Update the hero subtitle | Changed in all three languages, machine translations flagged, merged | R0 | USD 0.08 |
| Empty review after the last one | Correct fix and test, merged | R1 | USD 0.10 |
| Mobile menu stays open | First run: a type error in the new test, so the PR came out as a **draft**. Re-run as a dry run on the cheaper model: fixed, merged | R1 | USD 0.18 (`claude-sonnet-5-5`), then USD 0.01 (`claude-haiku-5-5`) |

The first runs also exposed problems in the pipeline. Each time it **failed closed** - nothing bad merged, no runaway cost, and a comment on the issue saying what happened:

- The package manager tried to download dependencies inside the offline container and stalled. Fixed, and the agent now has a 15-minute timeout.
- The agent's chained shell commands were refused. It now runs each check on its own, with no wider permissions.
- A model name pasted with a trailing newline was refused by the proxy - correctly, since unknown models are never allowed.

## How the delivery jobs are separated

The sandbox treats generated code as untrusted. The agent container and checks run separately from the gate and publisher.

| Job | Runs agent code | Credentials | What it does |
|---|---|---|---|
| Intake | No | Read the repo, write to the issue | Freezes the ticket as it was when labelled, with comments from the requester, maintainers and the bot, and screenshots |
| Agent | Yes | None | Runs Claude Code in a container on an internal network. Output: a patch and a result file |
| Gate | No | Read only | Applies the patch to a clean checkout and runs [scripts/gate.ts](scripts/gate.ts) with [policy/policy.json](policy/policy.json) |
| Checks | Yes | None | Lint, format, type-check, unit tests, build, and the end-to-end tests from `main` |
| Publish | No | GitHub App | Commits, opens or updates the PR, comments and labels the issue, records the run |

Spending has three independent limits: USD 3 per run in the agent, USD 4.50 per run in the proxy (counted from real token usage, request by request), and a monthly cap on the API account.

### Known limits

- Four examples are too few to estimate a success rate.
- **The target is a small static site.** Real codebases have more context, slower tests and less forgiving changes.
- **The checks job runs agent code**, which could tamper with later steps of that job. The gate and the separate required PR checks limit the damage, but those green ticks are not proof on their own.
- Ticket text can contain malicious instructions. Isolation, policy checks and human review reduce this risk.
- **A ticket is frozen when it is labelled**, but an edit made just before the label goes on is not caught.
- **Not built yet:** a preview link for each PR, the requester accepting the change before review, and before/after screenshots.
- **One agent, one model.** There is no comparison with other agents or models yet.

## Run it locally

```sh
nvm use
corepack enable
pnpm install --frozen-lockfile
pnpm dev
```

Checks:

```sh
pnpm lint
pnpm format:check
pnpm type-check
pnpm test
pnpm build
pnpm exec playwright install chromium
pnpm test:e2e
```

`pnpm test:e2e` builds and serves the app itself. Set `BASE_URL` to run the same smoke tests against a deployed URL.

## Set up GitHub Issues delivery on a copy

| What | Where |
|---|---|
| GitHub App with Contents, Pull requests and Issues (read and write), installed on this repo only | GitHub settings |
| `AI_AGENT_APP_CLIENT_ID` | Repository variable |
| `AI_AGENT_APP_PRIVATE_KEY` | Repository secret |
| `ANTHROPIC_API_KEY` | Repository secret |
| `AGENT_MODEL`, `AGENT_MAX_BUDGET_USD`, `AGENT_TIMEOUT`, `AI_AGENT_APP_SLUG` (optional) | Repository variables |
| Labels | See `scripts/setup-labels.sh` for the label definitions. The helper is restricted to the owner’s NAU repositories. |
| Branch protection on `main`: PR checks and one review required, and the GitHub App never on the bypass list | Repository rules |

The festival defaults to `claude-sonnet-5-5`. Both Sonnet and Haiku calls incur costs. [Jira intake](docs/jira-intake.md) runs without a model. [Manual Jira delivery](docs/jira-delivery.md) uses the same App and model credentials with a separate approval.
