import { appendFileSync } from 'node:fs'
import { platform, verifyController } from './platform.ts'
import { adjustment, confirmation } from './reconciliation.ts'
import { pendingReservation } from './ticket-budget.ts'

export async function reconcile(env: NodeJS.ProcessEnv, apply: boolean) {
  verifyController(env, 'delivery')
  const {
    GITHUB_RUN_ID: review,
    DELIVERY_RUN: run,
    JIRA_KEY: key,
    GITHUB_TOKEN: reader,
    EVIDENCE_SHA256: digest,
    CONFIRMED: floor,
    CEILING: bound,
  } = env
  if (
    env.GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
    !review ||
    !run ||
    !key ||
    !reader ||
    !digest ||
    !floor ||
    !bound ||
    !/^[1-9]\d{0,6}$/.test(floor) ||
    !/^[1-9]\d{0,6}$/.test(bound)
  )
    throw new Error('Invalid reconciliation inputs')
  const claim = await pendingReservation(key, reader, run)
  const receipt = adjustment(claim, review, Number(floor), Number(bound), digest)
  const code = confirmation(receipt)
  const api = 'https://api.github.com/repos/' + platform.repository + '/'
  async function get(path: string) {
    const res = await fetch(api + path, {
      headers: { Authorization: 'Bearer ' + reader },
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    })
    if (res.status !== 200) throw new Error('Evidence unavailable')
    return res.json()
  }
  const original = await get('actions/runs/' + run)
  if (
    String(original.id) !== run ||
    original.repository?.full_name !== platform.repository ||
    original.path !== '.github/workflows/jira-delivery.yml' ||
    original.event !== 'workflow_dispatch' ||
    original.head_branch !== platform.defaultBranch ||
    original.actor?.login !== platform.operator ||
    original.run_attempt !== 1 ||
    original.status !== 'completed' ||
    original.conclusion !== 'failure' ||
    (await get('branches/run-log')).protected !== true
  )
    throw new Error('Unverified failed delivery')
  if (!apply) return { receipt, code }
  const reviews = await get('actions/runs/' + review + '/approvals')
  if (
    !Array.isArray(reviews) ||
    reviews.length !== 1 ||
    reviews[0]?.state !== 'approved' ||
    reviews[0].user?.login !== platform.operator ||
    reviews[0].comment !== code ||
    reviews[0].environments?.length !== 1 ||
    reviews[0].environments[0]?.name !== 'budget-review' ||
    !env.APP_TOKEN ||
    env.APP_SLUG !== platform.appSlug
  )
    throw new Error('Missing bound operator approval')
  const response = await fetch(api + 'contents/reconciliations/' + run + '.json', {
    method: 'PUT',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    headers: { Authorization: 'Bearer ' + env.APP_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      branch: 'run-log',
      message: 'Reconcile ' + key + ' delivery ' + run,
      content: Buffer.from(JSON.stringify(receipt)).toString('base64'),
    }),
  })
  if (response.status !== 201) throw new Error('Reconciliation not created')
  return { receipt, code }
}

if (import.meta.main) {
  const mode = process.argv[2]
  if (!['preview', 'apply'].includes(mode ?? '') || !process.env.GITHUB_STEP_SUMMARY)
    throw new Error('Missing review context')
  const { receipt, code } = await reconcile(process.env, mode === 'apply')
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    [
      '## Budget reconciliation ' + mode,
      'All amounts in micro-USD. The ceiling includes confirmed usage.',
      '',
      '```json',
      JSON.stringify(receipt, null, 2),
      '```',
      mode === 'preview'
        ? 'Verify the full provider evidence privately. Only if the ceiling covers all charges, approve budget-review with this exact comment.\n\n`' +
          code +
          '`'
        : 'Receipt created. Delivery requires a new Jira approval.',
      '',
    ].join('\n'),
  )
}
