# NAU delivery architecture and roadmap

NAU demonstrates how a fictional request can lead to a real, reviewed change.
A visitor can inspect the resulting code, checks, model cost and review history.

[Project site](https://pedromagalhaes.github.io/nau-web/) · [Sandbox setup](../README.md) · [Jira setup](jira-intake.md)

## What works today

The automatic Jira check ends before code generation. The owner can separately
authorize [manual Jira delivery](jira-delivery.md) for a specific transition.
The original GitHub Issues workflow continues to target the festival.

```mermaid
flowchart TD
    Form[Jira form] --> Ticket[NAU ticket]
    Ticket -->|To Do to Ready for AI| Rule[Jira Automation]
    Rule -->|workflow_dispatch| Read[Read ticket and check current status]
    Preview[Manual preview] -->|Any status| Parse[Validate ticket fields]
    Read --> Parse
    Parse --> Summary[Report target and criteria count in Actions]
    Summary -->|Configured transition only| Approval[Check latest change and receipt]
    Approval -->|Fresh explicit target| Dry[Prepare prompt and pin target main]
    Dry --> Receipt[Record preparation receipt]
    Receipt --> Baseline[Check unchanged target with selected profile]

    Manual[Owner dispatch with change ID] --> Access[Verify App access and target]
    Access -->|Delivery enabled for this transition| Claim[Reserve approval on run-log]
    Claim --> Recheck[Recheck Jira and target before model call]
    Recheck --> Isolated[Agent in selected repository]
    Isolated --> Policy[Target policy and isolated checks]
    Policy -->|Eligible tree and fresh approval| TargetPR[New target PR for review]
    TargetPR --> Log

    Issue[GitHub Issue] -->|ai-pilot| Intake[Collect ticket and pin festival revision]
    Intake --> Prompt[Prepare delivery prompt]
    Prompt --> Agent[Claude Code]
    Agent --> Gate[Check patch against policy]
    Gate -->|Allowed patch| Tests[Run checks]
    Tests --> Publish[Report outcome and record run]
    Gate -->|Blocked or no patch| Publish
    Publish -->|Eligible patch| PR[Festival PR for human review]
    Publish --> Log[run-log branch]
    Log --> Snapshot[Build nau-web snapshot]
```

For example, the Jira request to update the homepage headline selected
`nau-web`. The [transition run](https://github.com/pedromagalhaes/ai-delivery-sandbox/actions/runs/50815758694)
found the target and four lines of acceptance criteria. It left the homepage
unchanged. The [festival examples](../README.md#festival-examples) illustrate
the separate path that already produces PRs.

## Repository responsibilities

| Repository | Owns today | Example change |
|---|---|---|
| [ai-delivery-sandbox](../README.md) | Workflows, intake, risk policy, reporting and Northlight Festival | Adjust a risk rule or fix festival copy |
| [nau-web](https://github.com/pedromagalhaes/nau-web) | Site pages, translations, snapshot and metrics | Update a translated headline |
| [nau-lib-ui](https://github.com/pedromagalhaes/nau-lib-ui) | Vue components, design tokens and shared CSS | Fix how a countdown lays out its labels |
| [nau-lib-core](https://github.com/pedromagalhaes/nau-lib-core) | TypeScript logic, models, services and fixtures | Fix how a countdown computes remaining time |

A library fix reaches the site after a maintainer releases a version and the
site adopts it. Check the installed version when investigating a site issue.

## Festival delivery decisions

For the stricter Jira publication rules see [manual delivery](jira-delivery.md#boundaries-and-results).

The agent container has no repository credentials. It reaches the model
through a proxy with a separate spending limit. The [gate](../scripts/gate.ts)
classifies the patch using the [festival policy](../policy/policy.json).
The [reporter](../scripts/report.ts) combines that decision with check results.

| Result | Handling |
|---|---|
| R0 or R1, checks pass | Open or update a PR for review |
| R2, such as a change exceeding five files or 150 lines | Draft PR for developer triage |
| Allowed patch with failing checks | Draft PR with check results |
| R3, such as a forbidden path or added external resource | Block the patch |
| More information needed or outside scope | Explain the outcome on the issue |

The checks job runs generated code with network access. The workflow takes
the E2E suite from the base revision. Separate PR checks and human review
remain important. The agent cannot approve or merge its PR.

## Implementation order

The owner approved this sequence on 21 December 2026. Jira is the primary
entry point for the planned demo.

| Stage | Status | Milestone |
|---|---|---|
| 1. Document the design | Complete | Describe the current workflows and planned routing. |
| 2. Connect Jira intake | Dry run verified | Both sources use the same delivery ticket and prompt builder. Jira stops before code generation. |
| 3. Support explicit targets | Site verified in Actions | Select the policy and check the pinned baseline of each explicit target. |
| 4. Update the public site | Deployed | Validate historical and multi-repository records together. |
| 5. Exercise NAU-4 | Manual workflow prepared, live run pending | Obtain fresh approval and verify the homepage PR, checks and run record. |
| 6. Discover the target | Planned | Support AI-assisted repository selection for **Not sure**. |
| 7. Update Jira | Planned | Distinguish starting work, opening a PR and merging it. |
| 8. Exercise both libraries | Planned | Verify a ticket for each library, including distribution checks. |

Deploy the compatible site reader before publishing records for external PRs.
The festival can be retired after a successful site ticket. Library releases
and dependency upgrades remain separate maintainer actions.

## Proposed controls and open decisions

- **Approval.** The [dry run](jira-intake.md) checks the latest transition and skips recorded rehearsals. The manual workflow binds the ticket, transition and target to a single-use claim. Automatic paid dispatch remains out of scope.
- **Routing.** The reader distinguishes an empty selection from **Not sure**.
  The proposal allows read-only inspection across repositories, then one
  writable target. Decide when to request clarification or report a mismatch.
- **Policy.** Keep control scripts and target policies in the sandbox. Review
  allowed paths, commands and checks for each target before enabling writes.
- **Reporting.** The manual path publishes the key and operational metadata. Identify
  tickets by source and key, and PRs by repository and number. Keep old
  sandbox records readable without copying Jira descriptions into the site.

## Background

The [original MVP proposal](https://github.com/pedromagalhaes/ai-delivery-sandbox/blob/5d54a89e3c4fb0e2b846a84a902ba7932e50e9ca/docs/proposal.md)
explored production infrastructure, automatic merges and other deployment
models. Those ideas are outside the current fictional demo.
