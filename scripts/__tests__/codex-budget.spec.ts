import { expect, it } from 'vitest'
import { simulateBudget, forecastInput, compactionGoal } from '../codex-budget.ts'
import { codexRequest } from '../codex-proxy.ts'

it('matches the proxy for multibyte input and the first working token boundary', () => {
  const raw = JSON.stringify({
    model: 'gpt-5.4-mini',
    stream: true,
    instructions: '€'.repeat(100),
    tools: [{ type: 'namespace', name: 'mcp__nau' }],
    input: [
      { type: 'function_call', name: 'read', namespace: 'mcp__nau', call_id: '1', arguments: '{}' },
      { type: 'function_call_output', call_id: '1', output: 'test' },
    ],
  })
  const bytes = Buffer.byteLength(codexRequest(raw, 1))
  const minimum = Math.ceil((2 * (bytes + 4096) + 16384) * 0.75 + (1024 + 2048) * 4.5)
  for (const amount of [minimum - 1, minimum, 1000000]) {
    const sim = simulateBudget(bytes, amount)
    const actual = JSON.parse(codexRequest(raw, amount / 1e6))
    expect(sim.workingTokenCap).toBe(actual.tool_choice === 'none' ? 0 : actual.max_output_tokens)
    expect(sim.reservedInputTokens).toBe(bytes + 4096)
  }
})

it('replays a budget stop and compares a smaller request with the same remaining funds', () => {
  expect(simulateBudget(45146, 98955)).toMatchObject({
    workingTokenCap: 0,
    workingShortfallMicroUsd: 1020,
  })
  expect(simulateBudget(45146, 81652).workingTokenCap).toBe(0)
  expect(simulateBudget(45146 - 16419, 81652).workingTokenCap).toBeGreaterThanOrEqual(1024)
})

it('rejects invalid simulation inputs', () => {
  for (const value of [-1, 0.5, NaN, Infinity, 1048577]) {
    expect(() => simulateBudget(value, 10000)).toThrow(
      'Expected request bytes and remaining micro-USD',
    )
    expect(() => simulateBudget(1000, value)).toThrow(
      'Expected request bytes and remaining micro-USD',
    )
  }
})

it('finds the exact working threshold without reducing the safety allowance', () => {
  const plan = simulateBudget(31868, 76766)
  expect(plan).toMatchObject({
    workingTokenCap: 0,
    workingShortfallMicroUsd: 3292,
    bytesToFit: 2195,
    suggestedBytes: 29673,
  })
  expect(simulateBudget(29673, 76766).workingTokenCap).toBe(1024)
  expect(simulateBudget(29674, 76766).workingTokenCap).toBe(0)
  expect(simulateBudget(1, 0).suggestedBytes).toBeNull()
})

it('uses recent density for forecasting only and bounds the compaction goal', () => {
  const samples = [100, 110, 900].map((inputTokens) => ({
    bytes: 500,
    inputTokens,
    outputTokens: 30,
  }))
  expect(forecastInput(1000, [])).toBeNull()
  expect(forecastInput(1000, samples)).toBe(220)
  expect(simulateBudget(1000, 100000).reservedInputTokens).toBe(5096)
  expect(compactionGoal([])).toBe(4096)
  expect(compactionGoal(samples)).toBe(2048)
  expect(compactionGoal([{ ...samples[0]!, outputTokens: 1500 }])).toBe(3000)
  expect(compactionGoal([{ ...samples[0]!, outputTokens: 8192 }])).toBe(4096)
})
