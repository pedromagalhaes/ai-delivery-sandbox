import { platform, verifyController } from './platform.ts'
import { targetPlan } from './targets.ts'
import { validKey } from './jira.ts'

const [mode, repo, actor] = process.argv.slice(2)
const env = process.env
if (mode === 'validate') {
  for (const name of platform.repositories.keys()) targetPlan(name)
  console.log('Valid platform configuration')
} else if (mode === 'labels') {
  if (actor !== platform.operator || targetPlan(repo?.split('/')[1] ?? '').repository !== repo)
    throw new Error('Unapproved label target')
} else {
  verifyController(env, mode === 'intake' ? 'intake' : 'delivery')
  if (mode === 'publish') {
    if (!validKey(env.JIRA_KEY ?? '') || !/^\d+$/.test(env.CHANGE_ID ?? ''))
      throw new Error('Invalid publication identity')
    console.log(targetPlan(env.AGENT_TARGET ?? '').repository)
    console.log(platform.defaultBranch)
  } else if (mode === 'probe') {
    if (!platform.allowed.includes('codex')) throw new Error('Codex is disabled')
  } else if (mode !== 'intake') throw new Error('Unknown platform operation')
}
