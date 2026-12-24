import { afterEach, expect, it, vi } from 'vitest'
import { platform } from '../platform.ts'
import { syncJira } from '../jira-sync.ts'
import { readFileSync } from 'node:fs'

const opts = {
  key: 'NAU-7',
  run: '123',
  cloud: '00000000-0000-0000-0000-000000000000',
  authorization: 'mock',
  approver: 'owner',
  bot: 'sync',
  apply: true,
  confirmation: 'NAU-7:123-1:deployed',
}
const repo = platform.organisation + '/nau-web'
const sha = 'a'.repeat(40)
const record = {
  ticket: opts.key,
  targetRepo: 'nau-web',
  source: 'jira',
  outcome: 'pr',
  prNumber: 1,
  prUrl: 'https://github.com/' + repo + '/pull/1',
  runUrl: 'https://github.com/' + platform.repository + '/actions/runs/123',
}
const pr = {
  number: 1,
  html_url: record.prUrl,
  user: { login: platform.appSlug + '[bot]' },
  head: { ref: 'ai/jira-NAU-7-55', repo: { full_name: repo } },
  base: { ref: 'main', repo: { full_name: repo } },
  merged: true,
  state: 'closed',
  merged_at: '2026-01-01T10:00:00Z',
  merge_commit_sha: sha,
}
const deployment = {
  id: 1,
  sha,
  ref: 'main',
  environment: 'github-pages',
  performed_via_github_app: { slug: 'github-actions' },
  created_at: pr.merged_at,
}
const job = {
  run_id: 2,
  id: 3,
  head_sha: sha,
  head_branch: 'main',
  status: 'completed',
  conclusion: 'success',
  html_url: 'https://github.com/' + repo + '/actions/runs/2/job/3',
}
const status = {
  environment: deployment.environment,
  created_at: pr.merged_at,
  state: 'success',
  log_url: job.html_url,
}
const approved = {
  id: '55',
  author: { accountId: 'owner' },
  items: [{ fieldId: 'status', fromString: 'To Do', toString: 'Ready for AI' }],
}
const transition = {
  id: '22',
  to: { name: 'Ready for QA', statusCategory: { key: 'indeterminate' } },
  isGlobal: false,
  isAvailable: true,
}
const ticket = {
  key: opts.key,
  names: { customfield_1: 'Target repository' },
  fields: {
    project: { key: 'NAU' },
    summary: 'PRIVATE',
    description: 'PRIVATE\nAcceptance criteria:\nFilter PRIVATE\nKeyboard',
    customfield_1: { value: 'nau-web' },
    updated: pr.merged_at,
    status: { name: 'Ready for AI' },
  },
}
const original = structuredClone(platform.workflow)
afterEach(() => {
  Object.assign(platform.workflow, structuredClone(original))
  vi.unstubAllGlobals()
})

function setup() {
  platform.workflow.profile = 'automated'
  const history = [approved]
  const fixture = {
    history,
    issue: structuredClone(ticket),
    claim: { runId: '123' },
    writer: 'sync',
    transitions: [transition],
    comments: [] as unknown[],
    change: false,
    failed: false,
    closed: false,
    stop: false,
    postStatus: 204,
  }
  const writes: { url: string; data: string }[] = []
  let reads = 0
  const fetchMock = vi.fn<typeof fetch>(async (url, options) => {
    const u = new URL(String(url))
    if (options?.redirect !== 'error') throw Error('redirect')
    if (u.host === 'api.github.com') {
      if (options.headers && new Headers(options.headers).has('Authorization'))
        throw Error('credential leak')
      if (u.pathname.includes('/approvals/')) return Response.json(fixture.claim)
      if (u.pathname.includes('/contents/'))
        return Response.json(
          fixture.stop ? { ...record, outcome: 'blocked', prNumber: null, prUrl: null } : record,
        )
      if (u.pathname.endsWith('/pulls/1')) return Response.json({ ...pr, merged: !fixture.closed })
      if (u.pathname.endsWith('/deployments')) return Response.json([deployment])
      if (u.pathname.endsWith('/statuses')) return Response.json(fixture.failed ? [] : [status])
      if (u.pathname.endsWith('/jobs/3')) return Response.json(job)
    }
    if (u.host !== 'api.atlassian.com') throw Error('unexpected destination')
    if (options.method === 'POST') {
      writes.push({ url: u.pathname, data: String(options.body) })
      return new Response(null, { status: fixture.postStatus })
    }
    if (u.pathname.endsWith('/rest/api/3/myself'))
      return Response.json({ accountId: fixture.writer })
    if (u.pathname.endsWith('/changelog'))
      return Response.json({ total: history.length, startAt: 0, values: history })
    if (u.pathname.endsWith('/transitions'))
      return Response.json({ transitions: fixture.transitions })
    if (u.pathname.endsWith('/comment'))
      return Response.json({
        comments: fixture.comments,
        total: fixture.comments.length,
        startAt: 0,
      })
    if (u.pathname.endsWith('/issue/NAU-7')) {
      reads++
      const current = structuredClone(fixture.issue)
      if (fixture.change && reads > 1) current.fields.summary = 'updated'
      return Response.json(current)
    }
    throw Error('unexpected path')
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fixture, writes, fetchMock }
}
it('previews without writes and keeps ticket text out of evidence', async () => {
  const { writes } = setup()
  platform.workflow.profile = 'advisory'
  const preview = await syncJira({ ...opts, apply: false })
  expect(preview.applied).toBe(false)
  expect(preview.lines.join(' ')).toContain('Apply filters')
  expect(preview.lines.join(' ')).toContain('Shift+Tab')
  expect(JSON.stringify(preview)).not.toContain('PRIVATE')
  await expect(syncJira(opts)).rejects.toThrow('not authorised')
  expect(writes).toEqual([])
})
it('combines transition and comment after a verified review, with no second write', async () => {
  const { fixture, writes } = setup()
  fixture.history.push({
    id: '56',
    author: { accountId: 'sync' },
    items: [{ fieldId: 'status', fromString: 'Ready for AI', toString: 'In Review' }],
  })
  fixture.issue.fields.status.name = 'In Review'
  expect((await syncJira(opts)).applied).toBe(true)
  expect(writes[0]?.url).toMatch(/\/issue\/NAU-7\/transitions$/)
  const data = JSON.parse(writes[0]!.data)
  expect(data.transition).toEqual({ id: '22' })
  expect(writes[0]!.data).not.toContain('PRIVATE')
  fixture.comments.push({ ...data.update.comment[0].add, author: { accountId: 'sync' } })
  fixture.issue.fields.status.name = 'Ready for QA'
  fixture.history.push({
    id: '57',
    author: { accountId: 'sync' },
    items: [{ fieldId: 'status', fromString: 'In Review', toString: 'Ready for QA' }],
  })
  expect((await syncJira(opts)).applied).toBe(false)
  expect(writes).toHaveLength(1)
})
it('assisted posts only a localised checklist without optional evidence', async () => {
  const { fixture, writes } = setup()
  fixture.issue.fields.description = 'Mobile PRIVATE'
  fixture.postStatus = 201
  platform.workflow.profile = 'assisted'
  Object.assign(platform.workflow.qa, { language: 'pt-PT', includeEvidence: false })
  await syncJira(opts)
  expect(writes[0]?.url).toMatch(/\/comment$/)
  expect(writes[0]?.data).toContain('ecrã estreito')
  expect(writes[0]?.data).not.toMatch(/PRIVATE|https|transition/)
})
it.each([
  { writer: 'owner' },
  { claim: { runId: '99' } },
  { closed: true },
  { failed: true },
  { change: true },
  { transitions: [transition, transition] },
  { transitions: [{ ...transition, isGlobal: true }] },
  { transitions: [] },
  { transitions: [{ ...transition, to: { ...transition.to, statusCategory: { key: 'done' } } }] },
])('rejects unsafe delivery %#', async (patch) => {
  const { fixture, writes } = setup()
  Object.assign(fixture, patch)
  await expect(syncJira(opts)).rejects.toThrow(
    /Unexpected Jira writer|Unbound delivery|Delivery mismatch|not authorised|Delivery changed|Unsafe or ambiguous transition/,
  )
  expect(writes).toHaveLength(0)
})
it('rejects changes to the approved scope', async () => {
  const { fixture, writes } = setup()
  fixture.history.push({ ...approved, items: [{ ...approved.items[0]!, fieldId: 'description' }] })
  await expect(syncJira(opts)).rejects.toThrow('revision')
  expect(writes).toHaveLength(0)
})
it('never promotes a blocked delivery to QA', async () => {
  const { fixture, writes } = setup()
  fixture.stop = true
  fixture.postStatus = 201
  const r = await syncJira({ ...opts, confirmation: 'NAU-7:123-1:blocked' })
  expect(r.lines.join(' ')).not.toMatch(/QA|Criterion/)
  expect(writes[0]?.url).toMatch(/\/comment$/)
})
it('does not retry a rejected write', async () => {
  const { fixture, writes } = setup()
  fixture.postStatus = 403
  await expect(syncJira(opts)).rejects.toThrow('HTTP 403')
  expect(writes).toHaveLength(1)
})
it('isolates the owner dispatch from the agent', () => {
  const workflow = readFileSync('.github/workflows/jira-sync.yml', 'utf8')
  expect(workflow).toContain('github.actor == github.repository_owner')
  expect(workflow).toContain('default: preview')
  expect(workflow).toContain('environment: jira-sync')
  expect(workflow).not.toMatch(/contents: write|JIRA_API_TOKEN|OPENAI|run-agent|pull_request/)
})
