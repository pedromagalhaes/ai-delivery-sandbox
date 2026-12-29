import { setTimeout as delay } from 'node:timers/promises'
import { it, expect, vi } from 'vitest'
import { startDelivery } from '../start-delivery.ts'
import { platform } from '../platform.ts'

vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn<typeof delay>() }))

const args = [
  'NAU-99',
  'nau-web',
  'gpt-5.4-mini',
  platform.perRunUsd.toFixed(2),
  '--confirm-public-delivery',
]
const sha = 'a'.repeat(40)
const marker = 'jira-dry-run-NAU-99-42'
const binding = 'NAU-99:42:nau-web:codex'
function fixture(problem = '') {
  return vi.fn<(...argv: string[]) => string>((program, cmd, path, ...fields) => {
    if (program === 'git') return cmd === 'status' ? '' : sha
    if (cmd === 'workflow')
      return (
        'https://github.com/' +
        platform.repository +
        '/actions/runs/' +
        (fields[0] === 'jira-intake.yml' ? 1 : 2)
      )
    if (cmd === 'variable' && path === 'list')
      return JSON.stringify(problem === 'removed' ? [] : [{ name: 'JIRA_DELIVERY_APPROVAL' }])
    if (cmd === 'variable') return problem === 'replaced' ? 'other' : binding
    if (path === 'user') return problem === 'actor' ? 'other' : platform.operator
    if (path?.includes('/commits/')) return sha
    if (path === '-X' && fields[0] === 'POST') {
      if (problem === 'busy') throw new Error('Already authorized')
      return ''
    }
    if (path?.endsWith('/artifacts'))
      return JSON.stringify({
        total_count: problem === 'duplicate' ? 2 : 1,
        artifacts: [{ expired: problem === 'expired', name: marker }],
      })
    if (path?.endsWith('/jobs'))
      return JSON.stringify({
        jobs: [
          {
            name:
              'Check target baseline ' +
              marker +
              ' nau-web ' +
              (problem === 'target' ? 'b'.repeat(40) : sha) +
              ' expires ' +
              (Date.now() + (problem === 'stale' ? -1 : 600000)),
            conclusion: problem === 'skipped' ? 'skipped' : 'success',
          },
        ],
      })
    const intake = path?.endsWith('/1')
    return JSON.stringify({
      id: intake ? 1 : 2,
      head_sha: problem === 'revision' ? 'other' : sha,
      head_branch: platform.defaultBranch,
      head_repository: { full_name: platform.repository },
      event: 'workflow_dispatch',
      actor: { login: platform.operator },
      run_attempt: problem === 'retry' ? 2 : 1,
      path: '.github/workflows/' + (intake ? 'jira-intake.yml' : 'jira-delivery.yml'),
      status: 'completed',
      conclusion:
        (!intake && problem === 'removed') || problem === (intake ? 'intake' : 'delivery')
          ? 'failure'
          : 'success',
    })
  })
}

it('dispatches once after successful checks and clears the exact authorization', async () => {
  const cmd = fixture()
  await startDelivery(args, cmd)
  const calls = cmd.mock.calls
  expect(calls.filter((c) => c.includes('jira-delivery.yml'))).toHaveLength(1)
  expect(calls.find((c) => c.includes('jira-delivery.yml'))).toEqual(
    expect.arrayContaining([
      'change_id=42',
      'issue_key=NAU-99',
      'target=nau-web',
      'agent=codex',
      'manual_qa=false',
      'public_demo=true',
    ]),
  )
  expect(calls.find((c) => c.includes('POST'))).toContain('value=' + binding)
  expect(calls.at(-1)).toContain('delete')
})
it.each([
  'actor',
  'revision',
  'retry',
  'intake',
  'duplicate',
  'expired',
  'target',
  'skipped',
  'busy',
])('blocks delivery for %s', async (problem) => {
  const cmd = fixture(problem)
  await expect(startDelivery(args, cmd)).rejects.toThrow(
    /Unexpected|failed|ambiguous|Unverified|Already authorized/,
  )
  expect(cmd.mock.calls.flat()).not.toContain('jira-delivery.yml')
  expect(cmd.mock.calls.flat()).not.toContain('delete')
})
it('requires explicit scope, price and disclosure before contacting GitHub', async () => {
  const cmd = fixture()
  for (const i of [0, 1, 2, 3, 4]) {
    await expect(startDelivery(args.with(i, 'unknown'), cmd)).rejects.toThrow('confirmation')
  }
  expect(cmd).not.toHaveBeenCalled()
})
it('cleans up failed runs but leaves replacement approvals alone', async () => {
  const cmd = fixture('delivery')
  await expect(startDelivery(args, cmd)).rejects.toThrow('delivery.yml failed')
  expect(cmd.mock.calls.at(-1)).toContain('delete')
  const replaced = fixture('replaced')
  await startDelivery(args, replaced)
  expect(replaced.mock.calls.flat()).not.toContain('delete')
})

it.each(['', 'NAU / ', 'Other / '])(
  'binds controller receipts to the exact job prefix %s',
  async (prefix) => {
    const controller = await import('../controller.ts')
    const config = (await import('node:fs')).readFileSync('nau.platform.yml', 'utf8')
    const read = vi
      .spyOn(controller, 'readController')
      .mockReturnValue({ config, profiles: new Map(), browser: new Map() })
    try {
      const base = fixture()
      const cmd = (...parts: string[]) => {
        if (parts[0] === 'git' && parts.includes('status')) return ''
        const result = base(...parts)
        return result.replace('Check target baseline ', prefix + 'Check target baseline ')
      }
      const result = startDelivery(['--controller', ...args], cmd)
      const error = await result.catch((reason: Error) => reason.message)
      expect(error).toBe(prefix === 'NAU / ' ? undefined : 'Unverified baseline')
      expect(read).toHaveBeenCalledWith(process.cwd(), sha, sha)
      expect(base.mock.calls.flat().includes('jira-delivery.yml')).toBe(prefix === 'NAU / ')
    } finally {
      read.mockRestore()
    }
  },
)

it('never creates an authorization after the transition has expired', async () => {
  const cmd = fixture('stale')
  await expect(startDelivery(args, cmd)).rejects.toThrow('Expired')
  expect(cmd.mock.calls.flat()).not.toContain('POST')
  expect(cmd.mock.calls.flat()).not.toContain('jira-delivery.yml')
})

it('preserves the original failure when the authorization was already removed', async () => {
  const cmd = fixture('removed')
  await expect(startDelivery(args, cmd)).rejects.toThrow('delivery.yml failed')
  expect(cmd.mock.calls.flat()).not.toContain('delete')
})

it.each(['queued', 'in_progress', 'created'])(
  'handles expiry during %s without redispatch',
  async (state) => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1800000000000)
    const base = fixture()
    let polls = 0
    try {
      const cmd = (...parts: string[]) => {
        const result = base(...parts)
        if (parts[2]?.endsWith('/runs/2') && polls++ === 0) {
          clock.mockReturnValue(1800000600001)
          return JSON.stringify({
            ...JSON.parse(result),
            status: state === 'created' ? 'queued' : state,
          })
        }
        if (parts[2]?.endsWith('/runs/2/attempts/1/jobs'))
          return JSON.stringify(
            state === 'created' ? { total_count: 1, jobs: [{}] } : { total_count: 0, jobs: [] },
          )
        return result
      }
      const failure = await startDelivery(args, cmd).catch((error: Error) => error.message)
      expect(failure).toEqual(
        state === 'queued'
          ? 'Approval expired in the Actions queue. No jobs observed. Check the run before retrying.'
          : undefined,
      )
      expect(base.mock.calls.filter((c) => c.includes('jira-delivery.yml'))).toHaveLength(1)
      expect(base.mock.calls.at(-1)).toContain('delete')
    } finally {
      clock.mockRestore()
    }
  },
  10000,
)
