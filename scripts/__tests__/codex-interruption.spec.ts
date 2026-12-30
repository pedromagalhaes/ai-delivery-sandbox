import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { interruption } from '../codex-interruption.ts'

const ok = { model: 'gpt-5.4-mini', request: 1, usd: 0.02, spentUsd: 0.02 }
const stopped = {
  request: 2,
  stopped: true,
  category: 'response_error',
  httpStatus: 200,
  reason: 'unknown',
  message: 'private',
}
const log = (...events: unknown[]) => events.map((e) => JSON.stringify(e)).join('\n')

it('keeps the whole claim while reporting only confirmed spend', () => {
  const rows = Array.from({ length: 41 }, (_, i) => ({
    ...ok,
    request: i + 1,
    usd: 0.002,
    spentUsd: (i + 1) * 0.002,
  }))
  const result = interruption(
    log({ listening: 8080 }, ...rows, { ...stopped, request: 42 }),
    250000,
    true,
  )
  expect(result).toMatchObject({
    completed: 41,
    confirmedUsd: 0.082,
    heldMicroUsd: 250000,
    finalCostKnown: false,
    recover: true,
  })
  expect(JSON.stringify(result)).not.toContain('private')
  expect(() => interruption('', 0, true)).toThrow('Invalid reservation')
})

it('counts later confirmed usage without recovering a refused run', () => {
  const result = interruption(log({ refused: 'busy', httpStatus: 429 }, ok, stopped), 250000, true)
  expect(result).toMatchObject({ state: 'refused', recover: false, confirmedUsd: 0.02 })
})

it('rejects review candidates without trustworthy evidence of implementation and technical failure', () => {
  expect(interruption(log(ok, stopped), 250000, false).recover).toBe(false)
  for (const input of [
    '',
    log(ok),
    log({ ...stopped, request: 1 }),
    log(ok, { ...stopped, request: 3 }),
    log(ok, stopped, stopped),
    log(ok, stopped) + '\nbad',
    log({ ...ok, usd: 0.01 }, stopped),
    log({ ...ok, usd: 1, spentUsd: 1 }, stopped),
    log(ok, { refused: 'budget_limit', httpStatus: 429 }, stopped),
    log(ok, { ...stopped, category: 'response_incomplete' }),
    log(ok, { ...stopped, reason: 'insufficient_permissions' }),
    log(ok, { ...stopped, category: 'invalid_usage' }),
  ]) {
    expect(interruption(input, 250000, true).recover).toBe(false)
  }
})

it('writes only safe accounting and a review flag outside the agent workspace', () => {
  const dir = mkdtempSync(join(tmpdir(), 'codex-interruption-'))
  try {
    const out = join(dir, 'agent-output')
    mkdirSync(out)
    writeFileSync(join(out, 'implementation.md'), 'private')
    writeFileSync(join(out, 'proxy-log.jsonl'), log(ok, stopped))
    const summary = join(dir, 'summary')
    const output = join(dir, 'output')
    execFileSync(process.execPath, ['scripts/codex-interruption.ts'], {
      env: {
        RUNNER_TEMP: dir,
        GITHUB_STEP_SUMMARY: summary,
        GITHUB_OUTPUT: output,
        RESERVED_USD: '0.135000',
      },
    })
    expect(readFileSync(output, 'utf8')).toBe('recover=true\n')
    expect(readFileSync(summary, 'utf8')).toContain('Final cost unknown')
    const record = readFileSync(join(dir, 'codex-interruption.json'), 'utf8')
    expect(JSON.parse(record)).toMatchObject({ heldMicroUsd: 135000, confirmedUsd: 0.02 })
    expect(record + readFileSync(summary, 'utf8')).not.toContain('private')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('keeps recovery behind preflight and independent checks without allowing publication', () => {
  const workflow = readFileSync('.github/workflows/jira-delivery.yml', 'utf8')
  const recovery = workflow.slice(
    workflow.indexOf('      - id: interruption'),
    workflow.indexOf('\n  gate:'),
  )
  expect(recovery).toContain("steps.interruption.outputs.recover == 'true'")
  expect(recovery).toContain("steps.sealed.outcome == 'failure'")
  expect(recovery).toContain("steps.preflight.outcome == 'success'")
  expect(recovery).toContain('review-only-patch')
  expect(recovery).not.toContain('secrets.')
  expect(workflow).toContain(
    "needs.agent.result == 'failure' && needs.agent.outputs.recovered == 'true'",
  )
  expect(workflow.slice(workflow.indexOf('\n  checks:'))).toContain(
    "needs.gate.result == 'success'",
  )
  expect(workflow.slice(workflow.indexOf('\n  publish:'))).toContain(
    "needs.agent.result == 'success'",
  )
})
