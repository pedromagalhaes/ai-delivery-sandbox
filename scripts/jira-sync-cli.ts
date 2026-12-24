import { checkJiraAccount, syncJira } from './jira-sync.ts'
import { verifyController } from './platform.ts'

function required(name: string) {
  const value = process.env[name]
  if (!value?.trim()) throw new Error('Missing configuration')
  return value
}

try {
  verifyController(process.env, 'delivery')
  const mode = required('SYNC_MODE')
  if (
    required('GITHUB_EVENT_NAME') !== 'workflow_dispatch' ||
    !['preview', 'apply', 'check-account', 'test-comment'].includes(mode)
  )
    throw new Error('Unexpected trigger')
  const options = {
    key: required('JIRA_KEY'),
    cloud: required('JIRA_CLOUD_ID'),
    approver: required('JIRA_APPROVER_ID'),
    bot: required('JIRA_SYNC_ACCOUNT_ID'),
    authorization:
      'Basic ' +
      Buffer.from(required('JIRA_SYNC_EMAIL') + ':' + required('JIRA_SYNC_TOKEN')).toString(
        'base64',
      ),

    confirmation: process.env.SYNC_CONFIRMATION ?? '',
  }
  const diagnostic = mode === 'check-account' || mode === 'test-comment'
  if (diagnostic && process.env.DELIVERY_RUN) throw new Error('Unexpected delivery')
  const result = diagnostic
    ? await checkJiraAccount(options, mode === 'test-comment')
    : await syncJira({ ...options, run: required('DELIVERY_RUN'), apply: mode === 'apply' })
  console.log(JSON.stringify(result))
} catch {
  console.error(
    'Jira sync stopped. Check the profile, approval, delivery evidence and Jira permissions before a new preview.',
  )
  process.exitCode = 1
}
