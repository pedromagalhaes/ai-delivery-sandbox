import { codexModel } from './agent-profiles.ts'

const { inputPrice, outputPrice } = codexModel.usdPerMillion

// Conservative local allowance, not a tokenizer or a prediction of provider billing.
export function reservedInputTokens(bytes: number) {
  return bytes + 4096
}

export function inputReserve(bytes: number) {
  return reservedInputTokens(bytes) * inputPrice
}

export function workingBudget(bytes: number, available: number, nextBytes = bytes) {
  const next = inputReserve(nextBytes + 16384) + 2048 * outputPrice
  const room = available - inputReserve(bytes) - next
  const cap = Math.floor(room / outputPrice)
  return { next, room, cap, gap: Math.max(0, Math.ceil(1024 * outputPrice - room)) }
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
  const { next, cap, gap } = workingBudget(bytes, available)
  return {
    model: codexModel.id,
    requestBytes: bytes,
    availableMicroUsd: available,
    reservedInputTokens: reservedInputTokens(bytes),
    inputReserveMicroUsd: Math.ceil(inputReserve(bytes)),
    nextReserveMicroUsd: Math.ceil(next),
    workingTokenCap: cap >= 1024 ? Math.min(8192, cap) : 0,
    workingShortfallMicroUsd: gap,
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  if (args.length !== 2 || !args.every((value) => /^\d{1,7}$/.test(value)))
    throw new Error('Usage: node scripts/codex-budget.ts BYTES REMAINING_MICRO_USD')
  console.log(JSON.stringify(simulateBudget(Number(args[0]), Number(args[1]))))
}
