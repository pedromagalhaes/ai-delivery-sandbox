import { codexModel } from './agent-profiles.ts'

const { inputPrice, outputPrice } = codexModel.usdPerMillion

// Conservative local allowance, not a tokenizer or a prediction of provider billing.
export function reservedInputTokens(bytes: number) {
  return bytes + 4096
}

export function inputReserve(bytes: number) {
  return reservedInputTokens(bytes) * inputPrice
}

export type UsageSample = { bytes: number; inputTokens: number; outputTokens: number }

export function forecastInput(bytes: number, samples: UsageSample[]) {
  if (!samples.length) return null
  const ordered = samples.toSorted((a, b) => a.inputTokens / a.bytes - b.inputTokens / b.bytes)
  const median = ordered[Math.floor(ordered.length / 2)]!
  return Math.ceil((bytes * median.inputTokens) / median.bytes)
}

export function compactionGoal(samples: UsageSample[]) {
  if (!samples.length) return 4096
  return Math.min(4096, Math.max(2048, 2 * Math.max(...samples.map((s) => s.outputTokens))))
}

export function workingBudget(bytes: number, available: number, nextBytes = bytes) {
  const next = inputReserve(nextBytes + 16384) + 2048 * outputPrice
  const room = available - inputReserve(bytes) - next
  const cap = Math.floor(room / outputPrice)
  const deficit = 1024 * outputPrice - room
  const bytesToFit = Math.max(0, Math.ceil(deficit / (2 * inputPrice)))
  return { next, room, cap, gap: Math.max(0, Math.ceil(deficit)), bytesToFit }
}

export function simulateBudget(bytes: number, available: number) {
  if (
    !Number.isSafeInteger(bytes) ||
    bytes < 1 ||
    bytes > 1048576 ||
    !Number.isSafeInteger(available) ||
    available < 0 ||
    available > 1000000
  )
    throw new Error('Expected request bytes and remaining micro-USD')
  const { next, cap, gap, bytesToFit } = workingBudget(bytes, available)
  return {
    model: codexModel.id,
    requestBytes: bytes,
    availableMicroUsd: available,
    reservedInputTokens: reservedInputTokens(bytes),
    inputReserveMicroUsd: Math.ceil(inputReserve(bytes)),
    nextReserveMicroUsd: Math.ceil(next),
    workingTokenCap: cap >= 1024 ? Math.min(8192, cap) : 0,
    workingShortfallMicroUsd: gap,
    bytesToFit,
    suggestedBytes: bytesToFit >= bytes ? null : bytes - bytesToFit,
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  if (args.length !== 2 || !args.every((value) => /^\d{1,7}$/.test(value)))
    throw new Error('Usage: node scripts/codex-budget.ts BYTES REMAINING_MICRO_USD')
  console.log(JSON.stringify(simulateBudget(Number(args[0]), Number(args[1]))))
}
