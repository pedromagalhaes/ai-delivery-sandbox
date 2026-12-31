import { reviewedCost, type Reservation } from './reconciliation.ts'
import { codexModel } from './agent-profiles.ts'
import { validKey } from './jira.ts'
import { platform } from './platform.ts'

const units = 1_000_000
type Entry = { path: string; type: string; mode: string; sha: string; size: number }

function invalid(): never {
  throw new Error('Unverifiable ticket budget history')
}

async function get(path: string, token: string, raw = false) {
  const response = await fetch(
    'https://api.github.com/repos/' + platform.repository + '/git/' + path,
    {
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
      },
    },
  )
  if (response.status !== 200)
    throw new Error('Ticket budget unavailable (HTTP ' + response.status + ')')
  try {
    return await response.json()
  } catch {
    invalid()
  }
}

// Delivery concurrency serializes claims by Jira key, independently of target and agent.
async function history(key: string, token: string) {
  if (!validKey(key) || !token) invalid()
  const snapshot = await get('trees/run-log?recursive=1', token)
  if (snapshot?.truncated !== false || !Array.isArray(snapshot.tree)) invalid()
  const entries = new Map<string, Entry>()
  for (const entry of snapshot.tree) {
    if (typeof entry?.path !== 'string' || entries.has(entry.path)) invalid()
    entries.set(entry.path, entry)
  }
  async function read(entry: Entry) {
    if (
      entry.type !== 'blob' ||
      entry.mode !== '100644' ||
      !/^[a-f0-9]{40}$/.test(entry.sha) ||
      !Number.isSafeInteger(entry.size) ||
      entry.size <= 0 ||
      entry.size > 65536
    )
      invalid()
    return get('blobs/' + entry.sha, token, true)
  }
  const prefix = 'approvals/' + key + '-'
  const limit = Math.round(platform.perTicketUsd * units)
  const seen = new Set<string>()
  const pending: Reservation[] = []
  const reviews = new Set<string>()
  let spent = 0
  let held = 0
  for (const [path, entry] of entries) {
    if (!path.startsWith(prefix)) continue
    if (!/^\d+\.json$/.test(path.slice(prefix.length))) invalid()
    const { runId, baseSha, reservedMicroUsd } = await read(entry)
    if (
      typeof runId !== 'string' ||
      !/^[1-9]\d{0,19}$/.test(runId) ||
      seen.has(runId) ||
      typeof baseSha !== 'string' ||
      !/^[a-f0-9]{40}$/.test(baseSha)
    )
      invalid()
    seen.add(runId)
    // Legacy claims without a final record cannot release any allowance.
    const reserved = reservedMicroUsd === undefined ? units : reservedMicroUsd
    if (!Number.isSafeInteger(reserved) || reserved < 0 || reserved > units) invalid()
    const paid = entries.get('runs/' + runId + '-1.json')
    const manual = entries.get('manual-qa/' + runId + '-1.json')
    if (paid && manual) invalid()
    const record = paid ?? manual
    const receipt = entries.get('reconciliations/' + runId + '.json')
    if (receipt && (record || !reservedMicroUsd)) invalid()
    if (!record) {
      if (reservedMicroUsd) {
        const claim = {
          ticket: key,
          change: path.slice(prefix.length, -5),
          runId,
          baseSha,
          claimSha: entry.sha,
          reservedMicroUsd,
        }
        if (receipt) {
          const review = await read(receipt)
          if (reviews.has(review?.reviewRun)) invalid()
          spent += reviewedCost(claim, review)
          reviews.add(review.reviewRun)
          continue
        }
        pending.push(claim)
      }
      held += reserved
      continue
    }
    const result = await read(record)
    if (
      result.source !== 'jira' ||
      result.ticket !== key ||
      result.baseSha !== baseSha ||
      result.runUrl !== 'https://github.com/' + platform.repository + '/actions/runs/' + runId
    )
      invalid()
    if (manual) {
      if (
        result.costUsd !== 0 ||
        result.model !== null ||
        (reservedMicroUsd !== undefined && reserved !== 0)
      )
        invalid()
      continue
    }
    if (!reserved) invalid()
    if (result.model !== codexModel.id || result.costUsd === null) {
      held += reserved
      continue
    }
    if (
      !Number.isFinite(result.costUsd) ||
      result.costUsd <= 0 ||
      result.costUsd > reserved / units
    )
      invalid()
    spent += Math.ceil(result.costUsd * units)
  }
  const available = Math.min(Math.round(platform.perRunUsd * units), limit - spent - held)
  return { spent, held, available, pending }
}

export async function pendingReservation(key: string, token: string, runId: string) {
  const { pending } = await history(key, token)
  const claim = pending.find((item) => item.runId === runId)
  if (!claim) throw new Error('No matching outstanding paid reservation')
  return claim
}

export async function ticketBudget(key: string, token: string) {
  const { spent, held, available } = await history(key, token)
  if (available <= 0) throw new Error('Ticket budget exhausted or fully reserved')
  return { spent, held, available }
}
