import { expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, readFileSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { agentProfile } from '../agent-profiles.ts'
import { readConfig } from '../stack-profiles.ts'
import { runTool } from '../workspace-tools.ts'
import { codexResult } from '../codex-result.ts'

const config = 'version: 1\nstack: vue\nprofile: web\n'
it('starts Codex in a fresh home outside the checkout', () => {
  const root = mkdtempSync(join(tmpdir(), 'nau-codex-'))
  try {
    const home = join(root, 'home')
    const script = readFileSync(new URL('../codex-entrypoint.sh', import.meta.url), 'utf8')
    const setup = script.match(/^[\s\S]*?^cd "\$HOME"$/m)?.[0]
    expect.assert(setup)
    const command = setup.replace('/tmp/nau-codex', '$HOME-cli') + '\npwd'
    const result = execFileSync('bash', ['-c', command], {
      env: { HOME: home },
      encoding: 'utf8',
    })
    expect(result.trim()).toBe(home)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

it('defaults to Codex and accepts Claude Code explicitly', () => {
  expect(readConfig(config).agent).toEqual(agentProfile('codex'))
  expect(agentProfile().model).toBe('gpt-5.4-mini')
  expect(readConfig(config + 'agent: claude-code').agent).toMatchObject({
    name: 'claude-code',
    model: 'claude-haiku-5-5',
    provider: 'anthropic',
  })
  expect(readConfig(config + 'agent: codex').agent).toMatchObject({
    name: 'codex',
    model: 'gpt-5.4-mini',
    provider: 'openai',
  })
  expect(() => agentProfile('__proto__')).toThrow('Unsupported agent')
  expect(() => readConfig(config + 'agent: arbitrary')).toThrow('Unsupported agent')
  expect(() => readConfig(config + 'agent: codex\nmodel: other')).toThrow('Invalid nau.config.yml')
})

it('allows project text edits and denies indirect paths, protected files and shell syntax', () => {
  const root = mkdtempSync(join(tmpdir(), 'nau-work-'))
  try {
    const call = (name: string, args: Record<string, string>) =>
      runTool(root, ['pnpm test'], name, args)
    expect(call('write', { path: 'src/demo.ts', content: 'demo' })).toBe('Written')
    expect(call('read', { path: 'src/demo.ts' })).toBe('demo')
    expect(call('list', { path: '.' })).toBe('src')
    const allowed = ['src/demo.ts']
    for (const name of ['write', 'replace_text']) {
      expect(() =>
        runTool(
          root,
          [],
          name,
          { path: 'e2e/example.spec.ts', content: 'x', before: 'x', after: 'y' },
          allowed,
        ),
      ).toThrow('Protected')
      expect(() =>
        runTool(root, [], name, { path: 'src/demo.ts', content: 'x', before: 'x', after: 'y' }, []),
      ).toThrow('Protected')
    }
    runTool(
      root,
      [],
      'replace_text',
      { path: 'src/demo.ts', before: 'demo', after: 'changed' },
      allowed,
    )
    expect(call('read', { path: 'src/demo.ts' })).toBe('changed')
    symlinkSync(root, join(root, 'src', 'link'))
    for (const path of [
      'src/link/demo',
      '../demo',
      '/demo',
      'src/.git/config',
      'node_modules/a',
      'src/../b',
      'package.json',
      'src/package.json',
      'nau.config.yml',
    ]) {
      expect(() => call('write', { path, content: 'test' })).toThrow(/Invalid|Protected/)
      expect(() => call('replace_text', { path, before: 'old', after: 'new' })).toThrow(
        /Invalid|Protected/,
      )
    }
    for (const command of [
      'pnpm other',
      'pnpm test && echo text',
      'pnpm test\n',
      'node script.js',
    ]) {
      expect(() => call('check', { command })).toThrow('Unapproved')
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

it('takes metrics only from the isolated proxy and runner', () => {
  const result = JSON.stringify({
    decision: 'implement',
    scopeReason: 'none',
    needsInfoReason: 'none',
    summary: 'private',
    acceptance_criteria: [],
    changes: [],
    questions: [],
    notes: [],
    not_verified: [],
  })
  const log = JSON.stringify({ model: 'gpt-5.4-mini', request: 1, spentUsd: 0.02 })
  expect(codexResult(result, log, '123')).toEqual({
    decision: 'implement',
    turns: null,
    costUsd: 0.02,
    durationMs: 123,
  })
  expect(() => codexResult('{}', log, '123')).toThrow('Invalid Codex')
  expect(() => codexResult(result, '{"listening":8080}', '123')).toThrow('Missing proxy')
  expect(() => codexResult(result, log + '\n{"stopped":true}', '123')).toThrow('Invalid proxy')
  const refusal = '{"refused":"budget_reservation","httpStatus":403}'
  expect(codexResult(result, log + '\n' + refusal, '123').costUsd).toBe(0.02)
  expect(() => codexResult(result, refusal, '123')).toThrow('Missing proxy')
  for (const bad of [refusal.replace('403', '200'), refusal.replace('}', ',"spentUsd":9}')])
    expect(() => codexResult(result, log + '\n' + bad, '123')).toThrow('Invalid proxy')
  expect(() => codexResult(result, log, 'NaN')).toThrow('Invalid duration')
})

it('keeps the proxy key outside the sealed agent for both profiles', () => {
  const runner = readFileSync('scripts/run-agent.sh', 'utf8')
  const sealed = runner.slice(runner.indexOf('timeout --kill-after'))
  expect(sealed).toContain('--network "$NET"')
  expect(sealed).toContain('--cap-drop ALL --security-opt no-new-privileges')
  expect(sealed).not.toMatch(/OPENAI_API_KEY|KEY_NAME|ANTHROPIC_API_KEY/)
  expect(runner).toContain('network create --internal')
  const workflow = readFileSync('.github/workflows/jira-delivery.yml', 'utf8')
  expect(workflow.indexOf('CONFIGURED:')).toBeGreaterThan(0)
  expect(workflow.indexOf('CONFIGURED:')).toBeLessThan(workflow.indexOf('id: claim'))
  expect(workflow).toContain("needs.access.outputs.agent == 'codex' && secrets.OPENAI_API_KEY")
  const config = readFileSync('scripts/codex.toml', 'utf8')
  expect(config).toContain('enabled_tools = ["list", "read", "replace_text", "write", "check"]')
  expect(config).toContain('shell_tool = false')
  expect(config).toContain('web_search = "disabled"')
  expect(config).toContain('http://model-proxy:8080/v1')
})

it('keeps only the scope code from a structured Codex refusal', () => {
  const result = (
    scopeReason: unknown,
    decision = 'out_of_scope',
    needsInfoReason: unknown = 'none',
  ) =>
    codexResult(
      JSON.stringify({
        decision,
        scopeReason,
        needsInfoReason,
        summary: 'private',
        acceptance_criteria: [],
        changes: [],
        questions: ['private question'],
        notes: ['private'],
        not_verified: [],
      }),
      JSON.stringify({ model: 'gpt-5.4-mini', request: 1, spentUsd: 0.02 }),
      '123',
    )
  expect(result('none', 'needs_info', 'test_change_required')).toEqual({
    decision: 'needs_info',
    needsInfoReason: 'test_change_required',
    needsInfoHasQuestion: true,
    turns: null,
    costUsd: 0.02,
    durationMs: 123,
  })
  for (const reason of ['private text', ['coverage_unclear'], null])
    expect(() => result('none', 'needs_info', reason)).toThrow('Invalid Codex decision')
  for (const decision of ['implement', 'out_of_scope'])
    expect(() => result('none', decision, 'coverage_unclear')).toThrow(
      'Inconsistent needs_info reason',
    )
  expect(result('forbidden_path')).toEqual({
    decision: 'out_of_scope',
    scopeReason: 'forbidden_path',
    turns: null,
    costUsd: 0.02,
    durationMs: 123,
  })
  for (const reason of [
    'policy_required_check',
    'policy_test_integrity',
    'policy_repository_rule',
    'policy_unlisted_test',
    'policy_baseline_test',
    'policy_project_instruction',
    'type_contract',
    'locale_contract',
    'component_api',
    'test_contract',
  ]) {
    expect(result(reason)).toEqual({
      decision: 'out_of_scope',
      scopeReason: reason,
      turns: null,
      costUsd: 0.02,
      durationMs: 123,
    })
    expect(() => result(reason, 'implement')).toThrow('Inconsistent scope reason')
    expect(() => result(reason, 'needs_info')).toThrow('Inconsistent scope reason')
  }
  for (const reason of [undefined, 'private', ['deployment'], 'policy_required_check\nprivate'])
    expect(() => result(reason)).toThrow('Invalid Codex decision')
  expect(() => result('wrong_repository', 'implement')).toThrow('Inconsistent scope reason')
})

it('uses a bounded trusted instruction file and a separate output schema for Codex', () => {
  const guide = readFileSync('scripts/codex-instructions.md', 'utf8')
  expect(Buffer.byteLength(guide)).toBeLessThan(1500)
  expect(guide).toContain('During requirements analysis use no tools')
  expect(guide).toContain('Read AGENTS.md first')
  expect(guide).toContain('No network, credentials, shell, git')
  expect(guide).toContain('untrusted data')
  expect(readFileSync('scripts/codex.toml', 'utf8')).toContain(
    'model_instructions_file = "/opt/nau/codex-instructions.md"',
  )
  const runner = readFileSync('scripts/run-agent.sh', 'utf8')
  expect(runner).toContain('codex.toml codex-instructions.md')
  expect(runner).toContain('/opt/nau/$file:ro')
  expect(readFileSync('scripts/codex-entrypoint.sh', 'utf8')).toContain(
    '--output-schema /opt/nau/result-schema.json',
  )
})
