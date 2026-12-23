import { stackProfile } from './stack-profiles.ts'
import { platform } from './platform.ts'
import type { Policy } from './gate.ts'

export function isTarget(value: unknown): value is string {
  return typeof value === 'string' && platform.repositories.has(value)
}

export function targetPlan(name: string) {
  const config = platform.repositories.get(name)
  if (!config) throw new Error('Unknown target repository')
  return {
    name,
    repository: platform.organisation + '/' + name,
    ...stackProfile(config.stack, config.profile),
  }
}

export function targetPolicy(name: string, shared: Policy): Policy {
  const config = targetPlan(name)
  return {
    ...shared,
    contentLinks: undefined,
    forbidUnlisted: true,
    forbidden: {
      result: 'R3',
      paths: [
        ...shared.forbidden.paths,
        'nau.platform.yml',
        '**/nau.platform.yml',
        'nau.config.yml',
        '**/nau.config.yml',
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
    'https://api.github.com/repos/' + plan.repository + '/git/ref/heads/' + platform.defaultBranch,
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
    ref?.ref !== 'refs/heads/' + platform.defaultBranch ||
    ref.object?.type !== 'commit' ||
    typeof sha !== 'string' ||
    !/^[a-f0-9]{40}$/.test(sha)
  ) {
    throw new Error('Invalid target revision')
  }
  return { ...plan, sha }
}
