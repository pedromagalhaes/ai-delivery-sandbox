import { execFileSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { baselineExpiry } from './baseline.ts'
import { readController } from './controller.ts'
import { parsePlatform, platform as installed } from './platform.ts'
import { approvalValue, agentProfile } from './agent-profiles.ts'
import { validKey } from './jira.ts'

const variable = 'JIRA_DELIVERY_APPROVAL'
function command(program: string, ...args: string[]) {
  try {
    return execFileSync(program, args, {
      encoding: 'utf8',
      timeout: 30000,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim()
  } catch {
    throw new Error('Command failed. Check Actions and the approval variable before retrying.')
  }
}

export async function startDelivery(args: string[], runCommand = command) {
  const external = args[0] === '--controller'
  const sha = external ? runCommand('git', 'rev-parse', 'HEAD') : ''
  let platform = installed
  if (external) {
    const engine = fileURLToPath(new URL('../', import.meta.url))
    const revision = runCommand('git', '-C', engine, 'rev-parse', 'HEAD')
    if (runCommand('git', '-C', engine, 'status', '--porcelain'))
      throw new Error('Use a clean engine checkout')
    platform = parsePlatform(readController(process.cwd(), sha, revision).config)
    args = args.slice(1)
  }
  const { repository: repo, defaultBranch: branch, operator } = platform
  const base = 'repos/' + repo
  const actions = base + '/actions'
  const url = 'https://github.com/' + repo + '/actions/runs/'

  const [key, target, model, limit, confirmation] = args
  if (
    args.length !== 5 ||
    !key ||
    !validKey(key, platform.jira.project) ||
    !target ||
    !platform.repositories.has(target) ||
    !platform.allowed.includes('codex') ||
    model !== agentProfile('codex').model ||
    limit !== platform.perRunUsd.toFixed(2) ||
    confirmation !== '--confirm-public-delivery'
  )
    throw new Error('Invalid delivery confirmation')
  const gh = (...parts: string[]) => runCommand('gh', ...parts)
  const controllerSha = sha || runCommand('git', 'rev-parse', 'HEAD')
  const verify = () => {
    if (
      !/^[a-f0-9]{40}$/.test(controllerSha) ||
      (external &&
        (runCommand('git', 'rev-parse', 'HEAD') !== controllerSha ||
          runCommand('git', 'status', '--porcelain'))) ||
      runCommand(
        'git',
        'status',
        '--porcelain',
        '--',
        'nau.platform.yml',
        'scripts/agent-profiles.ts',
        'scripts/platform.ts',
      ) ||
      gh('api', 'user', '--jq', '.login') !== operator ||
      gh('api', base + '/commits/' + branch, '--jq', '.sha') !== controllerSha
    )
      throw new Error('Unexpected operator or controller revision')
  }
  const get = (path: string) => JSON.parse(gh('api', actions + '/' + path))
  const execute = async (
    workflow: string,
    fields: string[],
    minutes: number,
    expiresAt?: number,
  ) => {
    if (expiresAt && Date.now() >= expiresAt) throw new Error('Approval expired before dispatch')
    const link = gh(
      'workflow',
      'run',
      workflow,
      '-R',
      repo,
      '--ref',
      branch,
      '-f',
      'issue_key=' + key,
      ...fields.flatMap((v) => ['-f', v]),
    )
    const id = link.slice(url.length)
    if (!link.startsWith(url) || !/^\d+$/.test(id))
      throw new Error('Unknown dispatch result. Check Actions before retrying.')
    console.log(link)
    const deadline = Date.now() + minutes * 60000
    let started = false
    let announced = false
    while (Date.now() < deadline) {
      const run = get('runs/' + id)
      if (
        String(run.id) !== id ||
        run.head_sha !== controllerSha ||
        run.head_branch !== branch ||
        run.head_repository?.full_name !== repo ||
        run.event !== 'workflow_dispatch' ||
        run.actor?.login !== operator ||
        run.run_attempt !== 1 ||
        run.path !== '.github/workflows/' + workflow
      )
        throw new Error('Unexpected workflow revision')
      if (run.status === 'completed') {
        if (run.conclusion !== 'success') throw new Error(workflow + ' failed')
        return id
      }
      if (expiresAt && !started) {
        const remaining = expiresAt - Date.now()
        if (run.status === 'in_progress') {
          started = true
          console.log('Delivery started. Jira approval will be checked before spending.')
        } else if (remaining <= 0) {
          const jobs = get('runs/' + id + '/attempts/1/jobs')
          if (run.status === 'queued' && jobs.total_count === 0 && jobs.jobs?.length === 0)
            throw new Error(
              'Approval expired in the Actions queue. No jobs observed. Check the run before retrying.',
            )
          started = true
          console.log('Approval deadline reached. Waiting for the delivery outcome.')
        } else if (!announced) {
          console.log(
            'Waiting for delivery to start. Approval seconds left:',
            Math.floor(remaining / 1000),
          )
          announced = true
        }
      }
      await delay(5000)
    }
    throw new Error('Workflow wait expired. Check Actions before retrying.')
  }
  verify()
  const intake = await execute('jira-intake.yml', ['mode=transition'], 12)
  const receipt = get('runs/' + intake + '/artifacts')
  const artifact = receipt.artifacts?.[0]
  const prefix = 'jira-dry-run-' + key + '-'
  const change = artifact?.name?.slice(prefix.length)
  if (
    receipt.total_count !== 1 ||
    artifact?.expired !== false ||
    !artifact.name.startsWith(prefix) ||
    !/^\d+$/.test(change)
  )
    throw new Error('Missing or ambiguous approval receipt')
  const targetSha = gh(
    'api',
    'repos/' + platform.organisation + '/' + target + '/commits/' + branch,
    '--jq',
    '.sha',
  )
  const jobs = get('runs/' + intake + '/attempts/1/jobs')
  const expected =
    (external ? 'NAU / ' : '') +
    'Check target baseline ' +
    artifact.name +
    ' ' +
    target +
    ' ' +
    targetSha
  if (
    !/^[a-f0-9]{40}$/.test(targetSha) ||
    !jobs.jobs.every((job: { conclusion: string }) => job.conclusion === 'success')
  )
    throw new Error('Unverified baseline')
  verify()
  const expiresAt = baselineExpiry(jobs.jobs, expected)
  console.log('Jira approval expires at', new Date(expiresAt).toISOString())
  const value = approvalValue(key, change, target, 'codex')
  gh('api', '-X', 'POST', actions + '/variables', '-f', 'name=' + variable, '-f', 'value=' + value)
  try {
    await execute(
      'jira-delivery.yml',
      [
        'target=' + target,
        'mode=deliver',
        'agent=codex',
        'manual_qa=false',
        'public_demo=true',
        'change_id=' + change,
      ],
      60,
      expiresAt,
    )
  } finally {
    const names: { name: string }[] = JSON.parse(
      gh('variable', 'list', '-R', repo, '--json', 'name'),
    )
    if (
      names.some((item) => item.name === variable) &&
      gh('variable', 'get', variable, '-R', repo) === value
    )
      gh('variable', 'delete', variable, '-R', repo)
  }
}

if (import.meta.main) {
  try {
    await startDelivery(process.argv.slice(2))
  } catch (error) {
    console.error(
      error instanceof Error && error.constructor === Error
        ? error.message
        : 'Unexpected Actions metadata',
    )
    process.exitCode = 1
  }
}
