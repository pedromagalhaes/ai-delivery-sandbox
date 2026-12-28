import { isRefusal } from './codex-refusals.ts'
import { questionEvidence } from './clarification.ts'
import { agentProfile } from './agent-profiles.ts'
import { publicReasons, readableScopeReasons } from './report.ts'
import { platform } from './platform.ts'
import schema from './result-schema.json' with { type: 'json' }

export function codexResult(raw: string, logs: string, duration: string) {
  if (Buffer.byteLength(raw) > 102400) throw new Error('Oversized Codex result')
  const result = JSON.parse(raw)
  if (
    !result ||
    !schema.properties.decision.enum.includes(result.decision) ||
    !readableScopeReasons.includes(result.scopeReason) ||
    !schema.properties.needsInfoReason.enum.includes(result.needsInfoReason) ||
    typeof result.summary !== 'string' ||
    Object.keys(result).length !== schema.required.length
  )
    throw new Error('Invalid Codex decision')
  for (const field of schema.required.filter(
    (key) =>
      key !== 'decision' && key !== 'summary' && key !== 'scopeReason' && key !== 'needsInfoReason',
  )) {
    const value = result[field]
    if (!Array.isArray(value) || !value.every((item) => typeof item === 'string'))
      throw new Error('Invalid Codex result')
  }
  const durationMs = Number(duration)
  if (!Number.isSafeInteger(durationMs) || durationMs < 0 || !duration.trim())
    throw new Error('Invalid duration')
  let stop: 'budget' | 'no_progress' | undefined
  let costUsd = 0
  let count = 0
  for (const line of logs.trim().split('\n')) {
    if (isRefusal(line)) continue
    const event = JSON.parse(line)
    if (event.listening === 8080) continue
    if (
      event.model !== agentProfile('codex').model ||
      event.request !== count + 1 ||
      !Number.isFinite(event.spentUsd) ||
      event.spentUsd <= costUsd ||
      event.spentUsd > platform.perRunUsd
    )
      throw new Error('Invalid proxy accounting')
    count++
    costUsd = event.spentUsd
    stop =
      event.finalReason === 'budget' || event.finalReason === 'no_progress'
        ? event.finalReason
        : undefined
  }
  if (!count) throw new Error('Missing proxy accounting')
  return {
    decision: result.decision,
    ...publicReasons(result.decision, result.scopeReason, result.needsInfoReason),
    ...(result.decision === 'needs_info' ? questionEvidence(result.questions) : {}),
    ...(result.decision === 'needs_info' && stop ? { needsInfoStop: stop } : {}),
    turns: null,
    costUsd,
    durationMs,
  }
}
