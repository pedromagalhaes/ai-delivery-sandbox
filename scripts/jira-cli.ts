import { readJiraIssue } from './jira.ts'

const { JIRA_EMAIL, JIRA_API_TOKEN, JIRA_CLOUD_ID, JIRA_KEY, JIRA_MODE } = process.env
if (!JIRA_EMAIL || !JIRA_API_TOKEN || !JIRA_CLOUD_ID || !JIRA_KEY) {
  throw new Error('Missing Jira configuration')
}
if (JIRA_MODE !== 'preview' && JIRA_MODE !== 'transition') throw new Error('Invalid Jira mode')
const auth = Buffer.from(JIRA_EMAIL + ':' + JIRA_API_TOKEN).toString('base64')
const ticket = await readJiraIssue(
  JIRA_KEY,
  JIRA_MODE === 'transition',
  JIRA_CLOUD_ID,
  'Basic ' + auth,
)
console.log('Jira issue validated (read only).')
console.log('Target:', ticket.targetRepository ?? 'unassigned')
console.log('Acceptance criteria lines:', ticket.acceptanceCriteria.length)
