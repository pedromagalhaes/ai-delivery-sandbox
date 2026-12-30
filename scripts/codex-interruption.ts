import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { codexModel } from './agent-profiles.ts'
import { isRefusal } from './codex-refusals.ts'

const technical = new Set([
  'network',
  'timeout',
  'upstream_server',
  'stream_error',
  'empty_response',
])
const streamReasons = new Set([
  'unknown',
  'server_error',
  'internal_server_error',
  'service_unavailable',
  'model_overloaded',
  'overloaded',
  'request_timeout',
])

export function interruption(log: string, reserved: number, implementation: boolean) {
  if (!Number.isSafeInteger(reserved) || reserved <= 0 || reserved > 1000000)
    throw new Error('Invalid reservation')
  let completed = 0
  let spent = 0
  let recover = false
  let state = 'missing'
  let refused = false
  for (const line of log.trim().split('\n')) {
    if (!line || line === '{"listening":8080}') continue
    if (isRefusal(line)) {
      refused = true
      recover = false
      continue
    }
    let entry
    try {
      entry = JSON.parse(line)
    } catch {
      entry = null
    }
    if (!entry || entry.request !== completed + 1 || state === 'stopped') {
      state = 'invalid'
      recover = false
      break
    }
    if (entry.stopped === true) {
      state = 'stopped'
      recover =
        !refused &&
        implementation &&
        completed > 0 &&
        (technical.has(entry.category) ||
          (entry.httpStatus === 200 &&
            ['response_failed', 'response_error'].includes(entry.category) &&
            streamReasons.has(entry.reason)))
      continue
    }
    if (
      entry.model !== codexModel.id ||
      !Number.isFinite(entry.spentUsd) ||
      entry.spentUsd <= spent ||
      entry.spentUsd > reserved / 1e6 ||
      !Number.isFinite(entry.usd) ||
      entry.usd <= 0 ||
      Math.abs(spent + entry.usd - entry.spentUsd) > 1e-12
    ) {
      state = 'invalid'
      break
    }
    completed++
    spent = entry.spentUsd
    state = 'interrupted'
  }
  return {
    model: codexModel.id,
    phase: implementation ? 'implementation' : 'analysis',
    completed,
    confirmedUsd: spent,
    heldMicroUsd: reserved,
    finalCostKnown: false,
    state: refused ? 'refused' : state,
    recover,
  }
}

if (import.meta.main) {
  const {
    RUNNER_TEMP: temp,
    GITHUB_STEP_SUMMARY: summary,
    GITHUB_OUTPUT: output,
    RESERVED_USD: budget,
  } = process.env
  if (!temp || !summary || !output || !budget || !/^0\.\d{6}$|^1\.000000$/.test(budget))
    throw new Error('Missing recovery context')
  const dir = temp + '/agent-output/'
  const path = dir + 'proxy-log.jsonl'
  const record = interruption(
    existsSync(path) ? readFileSync(path, 'utf8') : '',
    Math.round(Number(budget) * 1e6),
    existsSync(dir + 'implementation.md'),
  )
  writeFileSync(temp + '/codex-interruption.json', JSON.stringify(record), {
    flag: 'wx',
    mode: 0o600,
  })
  appendFileSync(
    summary,
    'Codex interrupted during ' +
      record.phase +
      '. Completed requests ' +
      record.completed +
      '. Confirmed usage USD ' +
      record.confirmedUsd.toFixed(8) +
      '. Final cost unknown. Full reservation held in micro-USD ' +
      record.heldMicroUsd +
      '. No automatic publication.\n',
  )
  appendFileSync(output, 'recover=' + record.recover + '\n')
}
