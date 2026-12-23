const profiles = {
  'claude-code': {
    model: 'claude-haiku-5-5',
    provider: 'anthropic',
    package: '@anthropic-ai/claude-code@2.1.352',
  },
  codex: { model: 'gpt-5.3-codex', provider: 'openai', package: '@openai/codex@0.179.0' },
}

export const defaultAgent = 'codex'

export function agentProfile(name: string = defaultAgent) {
  if (!Object.hasOwn(profiles, name)) throw new Error('Unsupported agent')
  return { name, ...profiles[name as keyof typeof profiles] }
}

export function approvalValue(key: string, change: string, target: string, agent: string) {
  const values = [key, change, target]
  if (agentProfile(agent).name === 'codex') values.push('codex')
  return values.join(':')
}
