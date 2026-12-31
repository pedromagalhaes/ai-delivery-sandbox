import { afterEach, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { adjustment, confirmation } from '../reconciliation.ts'
import { reconcile } from '../reconcile-cli.ts'
import { pendingReservation, ticketBudget } from '../ticket-budget.ts'
import { parsePlatform, platform } from '../platform.ts'
import { codexModel } from '../agent-profiles.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const baseSha = 'a'.repeat(40)
const key = 'NAU-15'
const claim = { runId: '12', baseSha, reservedMicroUsd: 250000 }
const run = {
  source: 'jira',
  ticket: key,
  baseSha,
  runUrl: 'https://github.com/' + platform.repository + '/actions/runs/12',
  model: codexModel.id,
  costUsd: 0.0810001,
}
function history(files: Record<string, unknown>, truncated = false) {
  vi.spyOn(platform, 'perRunUsd', 'get').mockReturnValue(0.25)
  vi.spyOn(platform, 'perTicketUsd', 'get').mockReturnValue(0.25)
  const tree = Object.keys(files).map((path, i) => ({
    path,
    mode: '100644',
    type: 'blob',
    size: 200,
    sha: String(i + 1).padStart(40, '0'),
  }))
  const request = vi.fn<(url: string, options: RequestInit) => Promise<Response>>(
    async (url, options) => {
      expect(options.redirect).toBe('error')
      const root = 'https://api.github.com/repos/' + platform.repository + '/git/'
      if (url === root + 'trees/run-log?recursive=1') return Response.json({ tree, truncated })
      const entry = tree.find((e) => url === root + 'blobs/' + e.sha)
      return entry ? Response.json(files[entry.path]) : new Response(null, { status: 404 })
    },
  )
  vi.stubGlobal('fetch', request)
  return request
}
const reserve = () => ticketBudget(key, 'mock')
it('defaults to the per-run ceiling and validates independent ticket caps', () => {
  const source = readFileSync('scripts/__tests__/fixtures/client.yml', 'utf8')
  const config = (value: string) =>
    parsePlatform(source.replace('budget:', 'budget:\n  perTicketUsd: ' + value))
  expect(parsePlatform(source).perTicketUsd).toBe(0.25)
  expect(config('0.50').perTicketUsd).toBe(0.5)
  for (const value of ['0.00', '1.01', 'NaN', '-1', '0.001'])
    expect(() => config(value)).toThrow('Invalid')
})
it('shares spend across approvals, rounds up and ignores similar ticket keys', async () => {
  const request = history({
    'approvals/NAU-150-1.json': null,
    'approvals/NAU-15-1.json': claim,
    'runs/12-1.json': run,
    'approvals/NAU-15-2.json': { ...claim, runId: '13', reservedMicroUsd: 50000 },
  })
  expect(await reserve()).toEqual({ spent: 81001, held: 50000, available: 118999 })
  expect(request).toHaveBeenCalledTimes(4)
})
it('retains the lower run ceiling', async () => {
  history({})
  vi.spyOn(platform, 'perTicketUsd', 'get').mockReturnValue(1)
  expect((await reserve()).available).toBe(250000)
})
it('counts legacy approvals and excludes confirmed manual QA', async () => {
  history({
    'approvals/NAU-15-1.json': { runId: '12', baseSha },
    'manual-qa/12-1.json': { ...run, model: null, costUsd: 0 },
    'approvals/NAU-15-2.json': { ...claim, runId: '13', reservedMicroUsd: 0 },
  })
  expect((await reserve()).available).toBe(250000)
})
it.each([
  {},
  { 'runs/12-1.json': { ...run, costUsd: 0.25 } },
  { 'runs/12-1.json': { ...run, costUsd: null } },
  { 'runs/12-1.json': { ...run, model: 'other' } },
])('blocks missing, unverified or exhausted spend %j', async (files) => {
  history({ 'approvals/NAU-15-1.json': claim, ...files })
  await expect(reserve()).rejects.toThrow('exhausted')
})
it.each([
  { costUsd: -1 },
  { costUsd: 0.26 },
  { ticket: 'NAU-1' },
  { baseSha: 'other' },
  { runUrl: 'other' },
])('rejects inconsistent evidence %j', async (overrides) => {
  history({ 'approvals/NAU-15-1.json': claim, 'runs/12-1.json': { ...run, ...overrides } })
  await expect(reserve()).rejects.toThrow('Unverifiable')
})
it('fails closed on truncated or unavailable history', async () => {
  const request = history({}, true)
  await expect(reserve()).rejects.toThrow('Unverifiable')
  request.mockResolvedValueOnce(new Response(null, { status: 403 }))
  await expect(reserve()).rejects.toThrow('HTTP 403')
})
it('feeds both limits from the same serialized approval reservation', () => {
  const workflow = readFileSync('.github/workflows/jira-delivery.yml', 'utf8')
  expect(workflow).toContain('group: jira-delivery-${{ inputs.issue_key || inputs.target }}')
  expect(workflow).toContain('budget: ${{ steps.reserve.outputs.budget }}')
  for (const name of ['AGENT_MAX_BUDGET_USD', 'AGENT_PROXY_MAX_USD'])
    expect(workflow).toContain(name + ': ${{ needs.access.outputs.budget }}')
})

const receipt = adjustment(
  { ticket: key, change: '1', ...claim, claimSha: '1'.padStart(40, '0') },
  '99',
  82483,
  130000,
  'b'.repeat(64),
)
const pending = { 'approvals/NAU-15-1.json': claim }
const path = 'reconciliations/12.json'

it('charges the entire approved ceiling once and preserves the cumulative cap', async () => {
  history({ ...pending, [path]: receipt })
  expect(await reserve()).toEqual({ spent: 130000, held: 0, available: 120000 })
  await expect(pendingReservation(key, 'mock', '12')).rejects.toThrow('No matching')
  history({
    ...pending,
    [path]: receipt,
    'approvals/NAU-15-2.json': { ...claim, runId: '14', reservedMicroUsd: 120000 },
  })
  await expect(reserve()).rejects.toThrow('exhausted')
})

it.each([
  { claimSha: 'c'.repeat(40) },
  { ticket: 'NAU-16' },
  { change: '2' },
  { runId: '11' },
  { operator: 'other' },
  { reviewRun: '12' },
  { confirmedMicroUsd: 0 },
  { ceilingMicroUsd: 82482 },
  { ceilingMicroUsd: 250001 },
  { ceilingMicroUsd: 100000.1 },
  { evidenceSha256: 'private' },
])('rejects invalid adjustment %j', async (override) => {
  history({ ...pending, [path]: { ...receipt, ...override } })
  await expect(reserve()).rejects.toThrow(/reconciliation/)
})

it('never reconciles manual, legacy or completed runs', async () => {
  for (const files of [
    { 'runs/12-1.json': run },
    { 'manual-qa/12-1.json': run },
    { 'approvals/NAU-15-1.json': { baseSha, runId: '12' } },
    { 'approvals/NAU-15-1.json': { ...claim, reservedMicroUsd: 0 } },
  ]) {
    history({ ...pending, ...files, [path]: receipt })
    await expect(reserve()).rejects.toThrow('Unverifiable')
  }
})

const installed = parsePlatform(readFileSync('nau.platform.yml', 'utf8'))
const context = {
  GITHUB_REPOSITORY: installed.repository,
  GITHUB_ACTOR: installed.operator,
  GITHUB_RUN_ATTEMPT: '1',
  GITHUB_REF: 'refs/heads/' + installed.defaultBranch,
  GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_RUN_ID: '99',
  DELIVERY_RUN: '12',
  JIRA_KEY: key,
  GITHUB_TOKEN: 'fixture',
  APP_TOKEN: 'fixture',
  APP_SLUG: platform.appSlug,
  CONFIRMED: '82483',
  CEILING: '130000',
  EVIDENCE_SHA256: receipt.evidenceSha256,
}
const original = {
  id: 12,
  repository: { full_name: platform.repository },
  path: '.github/workflows/jira-delivery.yml',
  event: 'workflow_dispatch',
  head_branch: platform.defaultBranch,
  actor: { login: platform.operator },
  run_attempt: 1,
  status: 'completed',
  conclusion: 'failure',
}
const approval = {
  state: 'approved',
  comment: confirmation(receipt),
  user: { login: platform.operator },
  environments: [{ name: 'budget-review' }],
}
function mockReview(reviews: unknown[], source = original, status = 201) {
  const request = history(pending)
  const base = request.getMockImplementation()!
  request.mockImplementation(async (url, options) => {
    if (url.endsWith('/actions/runs/12')) return Response.json(source)
    if (url.endsWith('/branches/run-log')) return Response.json({ protected: true })
    if (url.endsWith('/99/approvals')) return Response.json(reviews)
    if (options.method === 'PUT') return new Response(null, { status })
    return base(url, options)
  })
  return request
}
it('previews without writes and creates only the approved receipt without an overwrite SHA', async () => {
  const request = mockReview([approval])
  expect(await reconcile(context, false)).toEqual({ receipt, code: approval.comment })
  expect(request.mock.calls.some(([, init]) => init.method === 'PUT')).toBe(false)
  await reconcile(context, true)
  const writes = request.mock.calls.filter(([, init]) => init.method === 'PUT')
  expect(writes).toHaveLength(1)
  const [url, init] = writes[0]!
  expect(url).toBe('https://api.github.com/repos/' + platform.repository + '/contents/' + path)
  const data = JSON.parse(String(init.body))
  expect(data.branch).toBe('run-log')
  expect(data.sha).toBeUndefined()
  expect(JSON.parse(Buffer.from(data.content, 'base64').toString())).toEqual(receipt)
  mockReview([approval], original, 422)
  await expect(reconcile(context, true)).rejects.toThrow('not created')
})

it('requires a completed failure, trusted actor and unique approval of this exact preview', async () => {
  for (const reviews of [
    [],
    [approval, approval],
    [{ ...approval, state: 'rejected' }],
    [{ ...approval, user: { login: 'other' } }],
    [{ ...approval, environments: [{ name: 'jira-sync' }] }],
  ]) {
    const request = mockReview(reviews)
    await expect(reconcile(context, true)).rejects.toThrow('approval')
    expect(request.mock.calls.some(([, init]) => init.method === 'PUT')).toBe(false)
  }
  mockReview([approval])
  await expect(reconcile({ ...context, CEILING: '120000' }, true)).rejects.toThrow('approval')
  await expect(reconcile({ ...context, GITHUB_RUN_ATTEMPT: '2' }, true)).rejects.toThrow('operator')
  mockReview([approval], { ...original, conclusion: 'success' })
  await expect(reconcile(context, true)).rejects.toThrow('Unverified')
})

it('isolates the write job and serializes reconciliation with delivery', () => {
  const workflow = readFileSync('.github/workflows/jira-reconcile.yml', 'utf8')
  const caller = readFileSync('controller/workflows/jira-reconcile.yml', 'utf8')
  expect(workflow).toContain('group: jira-delivery-${{ inputs.issue_key }}')
  expect(workflow).toContain('needs: preview\n    environment: budget-review')
  expect(workflow.split('  apply:')[0]).not.toContain('permission-contents: write')
  expect(workflow).toContain('repositories: ${{ github.event.repository.name }}')
  expect(workflow + caller).not.toMatch(
    /OPENAI_API_KEY|ANTHROPIC_API_KEY|JIRA_API_TOKEN|secrets: inherit|run-agent/,
  )
})
