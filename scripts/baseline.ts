import { setTimeout as delay } from 'node:timers/promises'
import { approvalWindowMs } from './jira-dry-run.ts'
import { platform } from './platform.ts'
import { validKey } from './jira.ts'

type Request = { key: string; change: string; target: string; sha: string; controller: string }

type Job = { name: string; conclusion: string }

export function baselineExpiry(jobs: Job[], name: string, now = Date.now()) {
  const prefix = name + ' expires '
  const matches = jobs.filter((job) => job.name.startsWith(prefix))
  const job = matches[0]
  const stamp = job?.name.slice(prefix.length)
  if (
    matches.length !== 1 ||
    job?.conclusion !== 'success' ||
    !stamp ||
    !/^[1-9]\d{12}$/.test(stamp)
  )
    throw new Error('Unverified baseline')
  const expiry = Number(stamp)
  if (expiry <= now || expiry > now + approvalWindowMs)
    throw new Error('Expired or invalid baseline approval. A fresh Jira transition is required.')
  return expiry
}

export async function awaitBaseline(request: Request, token: string) {
  const { key, change, target, sha, controller } = request
  if (!validKey(key) || !/^\d+$/.test(change) || !token) throw new Error('Invalid baseline request')
  const marker = `jira-dry-run-${key}-${change}`
  const prefix = process.env.NAU_REUSABLE === 'true' ? 'NAU / ' : ''
  const name = prefix + `Check target baseline ${marker} ${target} ${sha}`
  async function get(path: string) {
    const response = await fetch(
      `https://api.github.com/repos/${platform.repository}/actions/${path}`,
      {
        headers: { Authorization: 'Bearer ' + token },
        signal: AbortSignal.timeout(15000),
        redirect: 'error',
      },
    )
    if (!response.ok) throw new Error('Baseline HTTP ' + response.status)
    return response.json()
  }
  const receipt = await get('artifacts?name=' + encodeURIComponent(marker))
  const artifact = receipt.artifacts?.[0]
  const id = artifact?.workflow_run?.id
  if (
    receipt.total_count !== 1 ||
    artifact?.name !== marker ||
    artifact.expired !== false ||
    !Number.isSafeInteger(id)
  )
    throw new Error('Missing or ambiguous intake receipt')
  console.log('Waiting for intake run', id)
  const deadline = Date.now() + 12 * 60_000
  while (Date.now() < deadline) {
    const run = await get('runs/' + id)
    if (
      run.path !== '.github/workflows/jira-intake.yml' ||
      run.event !== 'workflow_dispatch' ||
      run.head_repository?.full_name !== platform.repository ||
      run.head_branch !== platform.defaultBranch ||
      run.head_sha !== controller ||
      run.run_attempt !== 1
    )
      throw new Error('Untrusted intake revision')
    if (run.status === 'completed') {
      if (run.conclusion !== 'success') throw new Error('Intake failed')
      const result = await get(`runs/${id}/attempts/1/jobs`)
      baselineExpiry(result.jobs, name)
      return
    }
    await delay(10000)
  }
  throw new Error('Baseline wait expired')
}
