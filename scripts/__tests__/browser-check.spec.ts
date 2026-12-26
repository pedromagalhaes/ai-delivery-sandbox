// @vitest-environment node
import { readFileSync } from 'node:fs'
import { expect, it, vi, onTestFinished } from 'vitest'
import * as checks from '../browser-check.ts'
import * as profiles from '../repository-profile.ts'
import { parsePlatform, platform } from '../platform.ts'
import { targetPlan, targetPolicy } from '../targets.ts'
import { authorize } from '../jira-delivery.ts'
import policy from '../../policy/policy.json' with { type: 'json' }
import type { Policy } from '../gate.ts'

const raw = readFileSync('controller/nau.platform.yml', 'utf8')
const config = parsePlatform(raw.replace('vue/web', 'vue/web@shop'))
const row = { target: 'storefront', ticket: 'APP-1', spec: 'search.spec.ts', coverage: 'Search' }
it('accepts only reviewed web layouts, unique project keys and bounded test names', () => {
  const parse = (data: unknown) => checks.parseBrowserChecks(JSON.stringify(data), config)
  expect(parse([row])).toEqual([row])
  expect(() => checks.parseBrowserChecks(JSON.stringify([row]), parsePlatform(raw))).toThrow(
    'manifest',
  )
  for (const entry of [
    { target: 'unknown' },
    { ticket: 'OTHER-1' },
    { ticket: 'APP-0' },
    { spec: '../other.spec.ts' },
    { spec: 'x.js' },
    { coverage: 'a\nb' },
    { coverage: '</ticket>' },
    { coverage: 'x'.repeat(1025) },
    { command: 'shell' },
  ])
    expect(() => parse([{ ...row, ...entry }])).toThrow('manifest')
  for (const invalid of [[], [row, row], null, {}, Array(101).fill(row)])
    expect(() => parse(invalid)).toThrow('manifest')
  expect(() => checks.parseBrowserChecks('{', config)).toThrow('manifest')
})

it.each(['vue', 'react'])('limits %s edits for the exact approved ticket only', (stack) => {
  const name = 'storefront'
  const app = stack === 'vue' ? 'src/App.vue' : 'src/App.tsx'
  const unit = 'src/__tests__/App.spec.ts'
  platform.repositories.set(name, { stack, profile: 'web', layout: 'shop' })
  onTestFinished(() => {
    platform.repositories.delete(name)
    vi.restoreAllMocks()
  })
  vi.spyOn(profiles, 'loadRepositoryProfile').mockReturnValue({
    paths: [app],
    tests: { [unit]: { before: 'a'.repeat(40), after: 'b'.repeat(40) } },
  })
  vi.spyOn(checks, 'browserChecks').mockReturnValue([{ ...row, ticket: 'NAU-1' }])
  expect(targetPlan(name, 'NAU-1').writableFiles).toEqual([app])
  expect(targetPlan(name, 'NAU-10').R1).toEqual([app, unit])
  expect(targetPlan(name, 'NAU-10').browser).toBeUndefined()
  expect(() => targetPlan('nau-web', 'NAU-1')).toThrow('target mismatch')
  expect(() => targetPolicy(name, policy as Policy)).toThrow('Missing ticket')
  const ticket = {
    source: 'jira' as const,
    key: 'NAU-1',
    status: 'Ready for AI',
    updated: '2026-01-01T10:00:00Z',
    requestedTarget: name,
    targetRepository: name,
    title: 'Search',
    description: 'Search',
    requestType: 'Change',
    acceptanceCriteria: ['Search'],
  }
  const change = { actor: 'reviewer', id: '1', created: ticket.updated }
  const approve = (agent: string) =>
    authorize(
      ticket,
      change,
      'reviewer',
      name,
      '1',
      'NAU-1:1:storefront:codex',
      Date.parse(ticket.updated) + 500,
      agent,
    )
  expect(() => approve('claude-code')).toThrow('require Codex')
  const { prompt } = approve('codex')
  expect(prompt).toContain('R1 candidates: ' + app + '.')
  expect(prompt).toContain('Target tests are read-only')
  expect(prompt).toContain('mandatory Playwright test')
  expect(prompt).not.toContain(unit)
  expect(prompt.includes('pnpm build runs type-check')).toBe(stack === 'react')
})
