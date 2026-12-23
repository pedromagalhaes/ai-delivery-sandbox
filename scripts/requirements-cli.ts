import { readFileSync, writeFileSync } from 'node:fs'
import { implementationPrompt, validateAnalysis } from './requirements.ts'

try {
  const [dir, profile, prompt] = process.argv.slice(2)
  if (!dir || !prompt || (profile !== 'codex' && profile !== 'claude-code')) throw new Error()
  const raw = readFileSync(dir + '/analysis-run.json', 'utf8')
  let result = raw
  if (profile === 'claude-code') {
    const cli = JSON.parse(raw)
    if (cli.is_error !== false || cli.subtype !== 'success' || typeof cli.result !== 'string')
      throw new Error()
    result = cli.result
  }
  const analysis = validateAnalysis(result)
  const save = (name: string, text: string) =>
    writeFileSync(dir + '/' + name, text, { mode: 0o600, flag: 'wx' })
  if (analysis.decision === 'ready') {
    save('implementation.md', implementationPrompt(readFileSync(prompt, 'utf8'), result))
  } else {
    save('agent-run.json', raw)
    if (profile === 'claude-code') save('result.json', analysis.data)
  }
  console.log(analysis.decision)
} catch {
  console.error('Requirements analysis failed validation')
  process.exitCode = 1
}
