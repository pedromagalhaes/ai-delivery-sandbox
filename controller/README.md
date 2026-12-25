# NAU Controller

Use this template to create **nau-controller** in your organisation. This repository calls the NAU engine at one reviewed Git commit. All execution takes place in your GitHub Actions account. Use public demo repositories and fictional tickets only.

## Start without AI

1. Enable GitHub Actions on Linux with Docker. Keep the controller and targets under one owner with the same default branch name. Replace the example GitHub, Jira and repository settings in [nau.platform.yml](nau.platform.yml). Use one Jira project per installation. The sample selects Codex, an advisory workflow and a USD 0.25 per-run model budget.
2. Add a matching nau.config.yml to each application. A Vue website and a Vue CMS use vue/web. A Vue component library uses vue/ui. Follow the [stack requirements](https://github.com/pedromagalhaes/ai-delivery-sandbox/blob/main/docs/stack-profiles.md). Keep repository layouts under policy/profiles in this controller.
3. Run **PR checks** manually. Require the validation check and Owner approval on the controller, protect each main branch and run-log, and restrict updates to the authorised identities. Follow the [GitHub App and Jira setup](https://github.com/pedromagalhaes/ai-delivery-sandbox/blob/main/docs/jira-delivery.md). Install a dedicated App only on this controller and approved targets. Never commit credentials.
4. Configure Actions variables AI_AGENT_APP_CLIENT_ID and JIRA_CLOUD_ID and secrets AI_AGENT_APP_PRIVATE_KEY, JIRA_EMAIL, JIRA_API_TOKEN and JIRA_APPROVER_ID. Leave JIRA_DELIVERY_APPROVAL unset. Run **Jira target delivery** in access mode for each repository. Run **Jira intake** in preview mode, then validate one fresh human approval and the baseline in transition mode.
5. For an explicitly authorised public demo, configure the model secret in the controller, bind the approval to one transition, target and agent, and dispatch delivery. Review the resulting PR manually. Clear the approval variable afterwards. Jira writes require separate credentials in a protected jira-sync environment and explicit configuration.

## Update the engine

Review the new revision and regenerate all workflow files together from a clean engine checkout. Keep your local configuration and profiles. A mixed revision or modified caller stops validation. Run PR checks and the no-cost rehearsal again before a paid delivery.
