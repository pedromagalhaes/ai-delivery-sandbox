import { createHash } from 'node:crypto'
import { platform } from './platform.ts'

export interface Reservation {
  ticket: string
  change: string
  runId: string
  baseSha: string
  claimSha: string
  reservedMicroUsd: number
}

export function adjustment(
  claim: Reservation,
  reviewRun: string,
  confirmedMicroUsd: number,
  ceilingMicroUsd: number,
  evidenceSha256: string,
) {
  if (
    !/^[1-9]\d{0,19}$/.test(reviewRun) ||
    reviewRun === claim.runId ||
    !Number.isSafeInteger(confirmedMicroUsd) ||
    confirmedMicroUsd <= 0 ||
    !Number.isSafeInteger(ceilingMicroUsd) ||
    ceilingMicroUsd < confirmedMicroUsd ||
    ceilingMicroUsd > claim.reservedMicroUsd ||
    !/^[a-f0-9]{64}$/.test(evidenceSha256) ||
    /^0+$/.test(evidenceSha256)
  )
    throw new Error('Invalid reconciliation evidence')
  return {
    version: 1,
    repository: platform.repository,
    ticket: claim.ticket,
    change: claim.change,
    runId: claim.runId,
    baseSha: claim.baseSha,
    claimSha: claim.claimSha,
    reservedMicroUsd: claim.reservedMicroUsd,
    reviewRun,
    operator: platform.operator,
    confirmedMicroUsd,
    ceilingMicroUsd,
    evidenceSha256,
  }
}

export function confirmation(value: ReturnType<typeof adjustment>) {
  return 'APPROVE-' + createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

export function reviewedCost(claim: Reservation, record: ReturnType<typeof adjustment>) {
  const expected = adjustment(
    claim,
    record.reviewRun,
    record.confirmedMicroUsd,
    record.ceilingMicroUsd,
    record.evidenceSha256,
  )
  if (
    typeof record.reviewRun !== 'string' ||
    typeof record.evidenceSha256 !== 'string' ||
    JSON.stringify(record) !== JSON.stringify(expected)
  )
    throw new Error('Unverifiable reconciliation')
  return expected.ceilingMicroUsd
}
