# ai-delivery-sandbox

**Someone writes "the menu stays open on my phone" in a ticket. A few minutes later there is a pull request that fixes it, with a regression test, green checks, a risk level and a plain-language summary. A developer only has to review it.**

This repository is a working experiment in that idea. The interesting part is not that an AI can write the fix. It is everything around the AI that makes the fix safe to accept: where the agent runs, what it can touch, who checks its work and who has the last word.

- **Live site:** https://pedromagalhaes.github.io/ai-delivery-sandbox/ - a landing page for a fictional event, Northlight Festival. Every name and fact on it is made up.
- **The full plan:** [docs/proposal.md](docs/proposal.md).

## Why it matters

Small requests (change this text, fix that button, this link does nothing) are cheap to do and expensive to schedule. They wait behind bigger work, and each one still costs a developer a context switch.

Coding agents can already make these changes. What stops teams from letting them is trust: an agent that reads tickets written by anyone, runs code and pushes branches is an attractive target, and a confident wrong answer looks just like a right one. This sandbox treats the agent as **untrusted** and puts the safety outside it.

## What happens to a ticket

1. **A requester opens an issue** with the *Change request* form, in plain language. GitHub Issues stand in for a ticketing system such as Jira.
2. **A maintainer adds the `ai-pilot` label.** Nothing runs without it, and only people with triage access can add labels. Editing the issue afterwards removes the label.
3. **The agent works in a sealed container**: no credentials, no internet, only a proxy to the model that holds the API key and caps spending.
4. **A deterministic gate** (plain code, no AI) reads the change and assigns a risk level from R0 (copy or design tokens only) to R3 (forbidden: workflows, config, dependencies, new external scripts, symlinks). R3 is blocked outright.
5. **The full test suite runs** on the change: lint, type-check, unit tests, build and end-to-end tests.
6. **The result lands where the requester is**: a pull request linked to the issue, questions back to the requester if the request is unclear, or an explanation of why it was blocked.
7. **A developer reviews and merges.** The agent cannot approve or merge, and branch protection requires checks and a review.

A typical run takes 2 to 5 minutes from label to pull request.

## Results so far

Real tickets from the [catalogue](docs/proposal.md#4-ticket-catalogue), run end to end on this repository:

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

## Why you can trust it, and how far

The pipeline is split into five jobs so that **code written by the agent never runs where a credential exists, and every decision is made where no agent code ran**:

| Job | Runs agent code | Credentials | What it does |
|---|---|---|---|
| Intake | No | Read the repo, write to the issue | Freezes the ticket as it was when labelled, with comments from the requester, maintainers and the bot, and screenshots |
| Agent | Yes | None | Runs Claude Code (`claude-sonnet-5-5`) in a container on an internal network. Output: a patch and a result file |
| Gate | No | Read only | Applies the patch to a clean checkout and runs [scripts/gate.ts](scripts/gate.ts) with [policy/policy.json](policy/policy.json) |
| Checks | Yes | None | Lint, format, type-check, unit tests, build, and the end-to-end tests from `main` |
| Publish | No | GitHub App | Commits, opens or updates the PR, comments and labels the issue, records the run |

Spending has three independent limits: USD 3 per run in the agent, USD 4.50 per run in the proxy (counted from real token usage, request by request), and a monthly cap on the API account.

### Known limits

- **Four real tickets is not a success rate.** The 40-ticket catalogue, including vague, forbidden and malicious tickets, has not been run as a whole yet. Until it is, read the results above as a demonstration, not a measurement.
- **The target is a small static site.** Real codebases have more context, slower tests and less forgiving changes.
- **The checks job runs agent code**, which could tamper with later steps of that job. The gate and the separate required PR checks limit the damage, but those green ticks are not proof on their own.
- **Prompt injection is contained, not solved.** Ticket text is untrusted. The container, the gate and human review stop a malicious ticket, not the agent's judgement.
- **A ticket is frozen when it is labelled**, but an edit made just before the label goes on is not caught.
- **Not built yet:** a preview link for each PR, the requester accepting the change before review, and before/after screenshots.
- **One agent, one model.** There is no comparison with other agents or models yet.

## Run it locally

```sh
nvm use                         # Node from .nvmrc
corepack enable                 # pnpm version from package.json
pnpm install --frozen-lockfile
pnpm dev                        # http://localhost:5173
```

Checks:

```sh
pnpm lint
pnpm format:check
pnpm type-check
pnpm test
pnpm build
pnpm exec playwright install chromium   # once
pnpm test:e2e
```

`pnpm test:e2e` builds and serves the app itself. Set `BASE_URL` to run the same smoke tests against a deployed URL.

## Set up the pipeline on a copy

| What | Where |
|---|---|
| GitHub App with Contents, Pull requests and Issues (read and write), installed on this repo only | GitHub settings |
| `AI_AGENT_APP_CLIENT_ID` | Repository variable |
| `AI_AGENT_APP_PRIVATE_KEY` | Repository secret |
| `ANTHROPIC_API_KEY` | Repository secret |
| `AGENT_MODEL`, `AGENT_MAX_BUDGET_USD`, `AGENT_TIMEOUT`, `AI_AGENT_APP_SLUG` (optional) | Repository variables |
| Labels | `scripts/setup-labels.sh` (once) |
| Branch protection on `main`: PR checks and one review required, and the GitHub App never on the bypass list | Repository rules |

The default model is `claude-sonnet-5-5`. For dry runs of the pipeline itself, set `AGENT_MODEL` to `claude-haiku-5-5` (about 20 times cheaper) and delete the variable again before testing real tickets: dry runs say nothing about the agent's quality.
