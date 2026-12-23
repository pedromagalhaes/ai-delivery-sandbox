# Configure a delivery controller

One controller serves one GitHub account or organisation and one Jira project.
Edit [nau.platform.yml](../nau.platform.yml) in the controller. It replaces
`policy/targets.json`. Every job reads the file from the pinned controller
checkout, even when the working directory is a target. A missing, symlinked
or invalid file stops execution. The shipped file contains the NAU defaults.

## Example installation

See the [complete React example](../scripts/__tests__/fixtures/client.yml).
It pairs `example-team/delivery-engine` with `storefront` and `elements`,
uses `trunk`, maps Jira project `APP` from `Backlog` to `Approved`, allows
only Claude Code and limits the delivery model budget to USD 0.25 per run.
This is an offline test fixture. It has no connection to a real customer.

1. Copy the example to the controller root as `nau.platform.yml` and replace
   its values. Keep this file under human review. Keep credentials, the Jira
   site ID and approver identity in the existing Actions settings.
2. Configure the GitHub App and branch protections using the
   [delivery runbook](jira-delivery.md). The controller and targets must
   share the configured default branch name. Keep the protected `run-log`
   branch separate. Use the operator's GitHub login for controller reviews and
   paid dispatches, including when the account owner is an organisation.
3. Map the Jira single-select target and request type fields and multiline
   criteria field by their exact display names. Configure the
   [automation rule](jira-intake.md) in Jira to dispatch intake on the
   controller default branch. The approval author must still match the
   configured Jira approver. A transition alone cannot spend the budget.
4. Register each target as `repository-name: stack/profile`. Use the short
   repository name. The owner is supplied by the controller. The target's own
   [nau.config.yml](stack-profiles.md) must match. A target may select an
   allowed agent. Without that field it inherits the platform default.
   Manual overrides are subject to the same allowlist.
5. With the pinned Node version, validate the controller and a local checkout
   before enabling a paid run.

```sh
node scripts/platform-cli.ts validate
node scripts/profile-cli.ts storefront ../storefront
```

6. Run delivery in `access` mode, then validate the Jira transition and
   baseline. A paid delivery still requires the separate approval and
   public demo confirmation. Enter the exact target name in Actions.
   Use `APP-1:<change-id>:storefront` for the example Claude Code installation.
   Codex requires a separate `:codex` suffix when enabled.

## Version 1 limits

The controller accepts a restricted YAML mapping up to 16 KiB, with
`version: 1` first, two-space indentation, plain values, full-line comments
and a bracketed list of allowed agents. All settings in the example are
required. Unknown or repeated keys, aliases and unapproved profiles fail
validation. Branch names must use one segment. Each repository uses a
reviewed Vue or React profile for web, UI or core.

The delivery budget accepts USD 0.01 to 1.00 per run. It is passed to the
proxy and runner. A request already in flight may exceed the estimate.
The separate Codex compatibility probe keeps its own USD 0.10 ceiling and is
disabled when Codex is disallowed. Cross-run ticket and monthly accounting
are not implemented. Unsupported budget fields are rejected.

The security settings are mandatory invariants. A client cannot disable
isolation, switch on automatic merge or opt out of human review. Configure
the actual required reviews and merge permissions in GitHub as well.
The engine opens proposals only. The operator cannot grant the agent new
commands, endpoints or model IDs through this file.

This release still uses the public GitHub target lookup, Node.js, pnpm and
public demo artifacts. Use fictional requests and public code only.
Private checkouts and confidential workloads require additional controls.
The NAU website, public snapshot and Pages redirect are separate from the
delivery engine. Do not enable the NAU Pages deployment for a client.
