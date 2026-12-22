import { readFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import { targetPlan, targetPolicy } from '../targets.ts'
import { evaluate, type FileChange } from '../gate.ts'
import { deliveryReport } from '../jira-delivery.ts'

vi.mock('../../policy/targets.json', () => ({
  default: { 'nau-web': { stack: 'react', profile: 'web' } },
}))

it('uses the approved React profile through planning, risk assessment and publication', () => {
  const plan = targetPlan('nau-web')
  expect(plan.agentCommands).toContain('pnpm build')
  expect(plan.agentCommands).not.toContain('pnpm build-only')
  expect(plan.baseOnlyPaths).toEqual(['e2e', 'playwright.config.ts'])
  const policy = targetPolicy(plan.name, JSON.parse(readFileSync('policy/policy.json', 'utf8')))
  const risk = (path: string) => {
    const file: FileChange = { path, status: 'M', added: 1, deleted: 0, addedLines: ['updated'] }
    return evaluate(policy, [file]).level
  }
  expect(risk('src/App.tsx')).toBe('R1')
  expect(risk('src/hooks/useTheme.ts')).toBe('R1')
  expect(risk('src/App.vue')).toBe('R3')
  expect(risk('nau.config.yml')).toBe('R3')
  const steps = Object.fromEntries(plan.checks.map((name) => [name, 'success']))
  const report = () => deliveryReport(plan.name, 'implement', 'R1', steps, 'success')
  expect(report().outcome).toBe('pr')
  delete steps['test:e2e']
  expect(report().outcome).toBe('failed')
})
