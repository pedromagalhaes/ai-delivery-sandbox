import { afterEach, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { ticketBudget } from '../ticket-budget.ts'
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
