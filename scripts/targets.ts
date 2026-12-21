import targets from '../policy/targets.json' with { type: 'json' }
import type { Policy } from './gate.ts'

export type Target = keyof typeof targets

export function isTarget(value: unknown): value is Target {
  return typeof value === 'string' && Object.hasOwn(targets, value)
}

export function targetPlan(name: string) {
  if (!isTarget(name)) throw new Error('Unknown target repository')
  const config = targets[name]
  return {
    name,
    repository: 'pedromagalhaes/' + name,
    checks: config.checks,
    baseOnlyPaths: config.baseOnlyPaths,
    agentCommands: config.checks
      .filter((check) => check !== 'test:e2e')
      .map((check) => 'pnpm ' + check),
  }
}

export function targetPolicy(name: string, shared: Policy): Policy {
  const config = targets[targetPlan(name).name]
  return {
    ...shared,
    contentLinks: undefined,
    forbidUnlisted: true,
    forbidden: {
      result: 'R3',
      paths: [
        ...shared.forbidden.paths,
        'src/fixtures/index.ts',
        '**/package.json',
        '**/.npmrc',
        '**/.env*',
      ],
    },
    levels: { R0: { paths: config.R0 }, R1: { paths: config.R1 } },
  }
}

export async function resolveTarget(name: string) {
  const plan = targetPlan(name)
  const response = await fetch(
    'https://api.github.com/repos/' + plan.repository + '/git/ref/heads/main',
    {
      headers: { Accept: 'application/vnd.github+json' },
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    },
  )
  if (!response.ok) throw new Error('Target revision HTTP ' + response.status)
  const ref = await response.json()
  const sha = ref?.object?.sha
  if (
    ref?.ref !== 'refs/heads/main' ||
    ref.object?.type !== 'commit' ||
    typeof sha !== 'string' ||
    !/^[a-f0-9]{40}$/.test(sha)
  ) {
    throw new Error('Invalid target revision')
  }
  return { ...plan, sha }
}
