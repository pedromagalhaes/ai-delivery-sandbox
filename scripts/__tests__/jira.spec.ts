// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest'
import { parseJiraIssue, readJiraIssue } from '../jira.ts'

const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] })
const criteria = [
  'Update both translations.',
  'Preserve typography.',
  'Check mobile.',
  'Keep other copy.',
]
const issue = {
  key: 'NAU-4',
  names: {
    customfield_10: 'Request type',
    customfield_11: 'Acceptance criteria',
    customfield_12: 'Target repository',
  },
  fields: {
    project: { key: 'NAU' },
    status: { name: 'To Do' },
    summary: 'Update the homepage headline',
    updated: '2026-12-21T11:00:00Z',
    description: { type: 'doc', content: [paragraph('Explain the platform.')] },
    customfield_10: { value: 'Content update' },
    customfield_11: {
      type: 'doc',
      content: [
        {
          type: 'bulletList',
          content: criteria.map((text) => ({ type: 'listItem', content: [paragraph(text)] })),
        },
      ],
    },
    customfield_12: { value: 'nau-web' },
  },
}
const cloud = '00000000-0000-0000-0000-000000000000'
afterEach(() => {
  vi.unstubAllGlobals()
})

it('reads NAU-4 in preview mode using the scoped Jira endpoint', async () => {
  const request = vi
    .fn<(url: URL, options: RequestInit) => Promise<Response>>()
    .mockResolvedValue(Response.json(issue))
  vi.stubGlobal('fetch', request)
  expect(await readJiraIssue('NAU-4', false, cloud, 'mock')).toMatchObject({
    source: 'jira',
    key: 'NAU-4',
    status: 'To Do',
    description: 'Explain the platform.',
    requestType: 'Content update',
    targetRepository: 'nau-web',
    acceptanceCriteria: criteria,
  })
  const [url, options] = request.mock.calls[0]!
  expect(url.origin + url.pathname).toBe(
    'https://api.atlassian.com/ex/jira/' + cloud + '/rest/api/3/issue/NAU-4',
  )
  expect(url.searchParams.get('expand')).toBe('names')
  expect(options.redirect).toBe('error')
})

it('requires Ready for AI for transition requests', () => {
  expect(() => parseJiraIssue(issue, 'NAU-4', true)).toThrow('status')
  const ready = structuredClone(issue)
  ready.fields.status.name = 'Ready for AI'
  expect(parseJiraIssue(ready, 'NAU-4', true).status).toBe('Ready for AI')
})

it('rejects moved issues, ambiguous fields and unrecognised repositories', () => {
  expect(() => parseJiraIssue(issue, 'NAU-5', false)).toThrow('mismatch')
  const changed = structuredClone(issue)
  changed.fields.project.key = 'OTHER'
  expect(() => parseJiraIssue(changed, 'NAU-4', false)).toThrow('mismatch')
  changed.fields.project.key = 'NAU'
  changed.fields.customfield_12.value = 'other'
  expect(() => parseJiraIssue(changed, 'NAU-4', false)).toThrow('repository')
  changed.fields.customfield_12.value = 'Not sure'
  expect(parseJiraIssue(changed, 'NAU-4', false).targetRepository).toBeNull()
  changed.names.customfield_10 = 'Target repository'
  expect(() => parseJiraIssue(changed, 'NAU-4', false)).toThrow('ambiguous')
})

it('rejects invalid input before sending requests and omits Jira error bodies', async () => {
  const request = vi
    .fn<(url: URL, options: RequestInit) => Promise<Response>>()
    .mockResolvedValue(new Response('private response', { status: 403 }))
  vi.stubGlobal('fetch', request)
  await expect(readJiraIssue('NAU-4/../OTHER-1', false, cloud, 'mock')).rejects.toThrow('key')
  await expect(readJiraIssue('NAU-4', false, 'bad', 'mock')).rejects.toThrow('cloud')
  expect(request).not.toHaveBeenCalled()
  await expect(readJiraIssue('NAU-4', false, cloud, 'mock')).rejects.toThrow(/^Jira HTTP 403$/)
})
