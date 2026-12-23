import { isTarget } from './targets.ts'
import { platform } from './platform.ts'

export function validKey(key: string) {
  return (
    key.startsWith(platform.jira.project + '-') &&
    /^[1-9]\d{0,9}$/.test(key.slice(platform.jira.project.length + 1))
  )
}

type ObjectValue = Record<string, unknown>

function object(value: unknown): ObjectValue {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Unexpected Jira response shape')
  }
  return value as ObjectValue
}

function required(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error('Missing Jira field: ' + field)
  return value.trim()
}

// Jira v3 uses Atlassian Document Format for multiline fields.
function plainText(value: unknown): string {
  if (typeof value === 'string') return value
  const node = object(value)
  if (node.type === 'text' && typeof node.text === 'string') return node.text
  if (node.type === 'hardBreak') return '\n'
  if (!Array.isArray(node.content)) throw new Error('Unsupported Jira rich text')
  return node.content.map(plainText).join(node.type === 'paragraph' ? '' : '\n')
}

export function parseJiraIssue(data: unknown, key: string, fromTransition: boolean) {
  const issue = object(data)
  const fields = object(issue.fields)
  const names = object(issue.names)
  if (!validKey(key) || issue.key !== key || object(fields.project).key !== platform.jira.project) {
    throw new Error('Jira issue or project mismatch')
  }
  const status = required(object(fields.status).name, 'status')
  if (fromTransition && status !== platform.jira.triggerStatus)
    throw new Error('Unexpected Jira status')

  function custom(name: string) {
    const ids = Object.keys(fields).filter(
      (id) => /^customfield_\d+$/.test(id) && names[id] === name,
    )
    if (ids.length !== 1) throw new Error('Missing or ambiguous Jira field: ' + name)
    return fields[ids[0]!]
  }

  const target = custom(platform.jira.targetField)
  const repo = target == null ? null : required(object(target).value, platform.jira.targetField)
  if (repo && repo !== platform.jira.unknownTarget && !isTarget(repo)) {
    throw new Error('Unknown target repository')
  }
  const criteria = required(
    plainText(custom(platform.jira.criteriaField)),
    platform.jira.criteriaField,
  )
  return {
    source: 'jira' as const,
    key,
    status,
    title: required(fields.summary, 'summary'),
    description: required(plainText(fields.description), 'description'),
    requestType: required(object(custom(platform.jira.typeField)).value, platform.jira.typeField),
    acceptanceCriteria: criteria
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean),
    requestedTarget: repo,
    targetRepository: repo === platform.jira.unknownTarget ? null : repo,
    updated: required(fields.updated, 'updated'),
  }
}

async function jiraGet(
  key: string,
  query: URLSearchParams,
  path: string,
  cloudId: string,
  authorization: string,
) {
  if (!validKey(key)) throw new Error('Invalid Jira key')
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(cloudId))
    throw new Error('Invalid Jira cloud ID')
  const url = new URL(`https://api.atlassian.com/ex/jira/${cloudId}/rest/api/3/issue/${key}`)
  url.pathname += path
  url.search = query.toString()
  const response = await fetch(url, {
    headers: { Authorization: authorization, Accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) throw new Error('Jira HTTP ' + response.status)
  return object(await response.json())
}

export async function readJiraIssue(
  key: string,
  fromTransition: boolean,
  cloudId: string,
  authorization: string,
) {
  const query = new URLSearchParams({
    expand: 'names',
    fields: '*all,-comment,-attachment,-worklog',
  })
  return parseJiraIssue(await jiraGet(key, query, '', cloudId, authorization), key, fromTransition)
}

export async function latestJiraChange(key: string, cloudId: string, authorization: string) {
  const page = (startAt: number) =>
    jiraGet(
      key,
      new URLSearchParams({ startAt: String(startAt), maxResults: '1' }),
      '/changelog',
      cloudId,
      authorization,
    )
  const first = await page(0)
  const total = first.total
  if (typeof total !== 'number' || !Number.isSafeInteger(total) || total < 1)
    throw new Error('Missing Jira history')
  const last = total === 1 ? first : await page(total - 1)
  if (
    last.total !== total ||
    last.startAt !== total - 1 ||
    !Array.isArray(last.values) ||
    last.values.length !== 1
  ) {
    throw new Error('Incomplete or changing Jira history')
  }
  const change = object(last.values[0])
  if (!Array.isArray(change.items)) throw new Error('Missing Jira changes')
  const statuses = change.items.map(object).filter((item) => item.fieldId === 'status')
  if (
    statuses.length !== 1 ||
    statuses[0]?.fromString !== platform.jira.fromStatus ||
    statuses[0]?.['toString'] !== platform.jira.triggerStatus
  ) {
    throw new Error('Expected a fresh configured status transition')
  }
  return {
    id: required(change.id, 'change ID'),
    created: required(change.created, 'change timestamp'),
    actor: required(object(change.author).accountId, 'transition author'),
  }
}
