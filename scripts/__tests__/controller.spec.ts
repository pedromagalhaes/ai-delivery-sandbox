import { execFileSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  symlinkSync,
  unlinkSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it, expect } from 'vitest'
import { callers, readController } from '../controller.ts'

const sha = 'a'.repeat(40)
it('passes the protected Jira credentials only to the sync job', () => {
  const path = '.github/workflows/jira-sync.yml'
  const workflow = readFileSync(path, 'utf8')
  const names = ['JIRA_APPROVER_ID', 'JIRA_SYNC_ACCOUNT_ID', 'JIRA_SYNC_EMAIL', 'JIRA_SYNC_TOKEN']
  expect(workflow).toContain('    environment: jira-sync\n')
  for (const name of names) {
    expect(workflow).toContain('      ' + name + ':\n        required: true\n')
  }
  const files = callers(sha)
  const sync = files.find((file) => file.path === path)
  expect(sync?.text.split('    secrets:\n')[1]?.trimEnd().split('\n')).toEqual(
    names.map((name) => '      ' + name + ': ${{ secrets.' + name + ' }}'),
  )
  for (const file of files.filter((file) => file.path !== path)) {
    expect(file.text).not.toContain('JIRA_SYNC_')
  }
})

it('pins every entry point without inheriting secrets or caller code', () => {
  expect(() => callers('main')).toThrow('full engine commit')
  const files = callers(sha)
  expect(files).toHaveLength(6)
  for (const { path, text } of files.filter((f) => f.path.includes('jira-'))) {
    expect(text).not.toContain('secrets: inherit')
    expect(text).not.toContain('ENGINE_REVISION')

    expect(text).toContain('pedromagalhaes/ai-delivery-sandbox/' + path + '@' + sha)
    const workflow = readFileSync(path, 'utf8')
    expect(workflow).toContain('workflow_call:')
    const jobs = workflow.split('    runs-on: ubuntu-latest').slice(1)
    expect(jobs.length).toBeGreaterThan(0)
    for (const job of jobs) {
      expect(job).toContain('ref: ${{ job.workflow_sha }}')
      expect(job).toContain('repository: ${{ job.workflow_repository }}')
      expect(job).toContain('.github/actions/controller')
    }
  }
})
it('reads only committed data and refuses inconsistent pins, identities and links', ({
  onTestFinished,
}) => {
  const d = mkdtempSync(join(tmpdir(), 'controller-'))
  onTestFinished(() => rmSync(d, { recursive: true, force: true }))
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: d, encoding: 'utf8', stdio: 'pipe' }).trim()
  git('init', '-q')
  function commit() {
    git('add', '.')
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      'commit',
      '-qm',
      'Fixture',
    )
    return git('rev-parse', 'HEAD')
  }
  mkdirSync(join(d, '.github/workflows'), { recursive: true })
  for (const { path, text } of callers(sha)) writeFileSync(join(d, path), text)
  const cfg = readFileSync('controller/nau.platform.yml', 'utf8').replace('vue/web', 'vue/web@shop')
  writeFileSync(join(d, 'nau.platform.yml'), cfg)
  mkdirSync(join(d, 'policy/profiles'), { recursive: true })
  const profile = join(d, 'policy/profiles/shop.json')
  writeFileSync(profile, '{}')
  const revision = commit()
  writeFileSync(profile, 'uncommitted')
  expect(
    readController(d, revision, sha, 'example-team/nau-controller').profiles.get('shop.json'),
  ).toBe('{}')
  expect(() => readController(d, revision, sha, 'other/nau-controller')).toThrow('identity')
  expect(() => readController(d, revision, 'b'.repeat(40))).toThrow('pin')
  expect(() => readController(d, sha, sha)).toThrow('revision')
  const folder = join(d, 'policy/browser')
  mkdirSync(folder)
  const spec = join(folder, 'search.spec.ts')
  const manifest = join(folder, 'checks.json')
  const row = { target: 'storefront', ticket: 'APP-1', spec: 'search.spec.ts', coverage: 'Search' }
  writeFileSync(manifest, JSON.stringify([row]))
  writeFileSync(spec, 'reviewed test')
  const pinned = commit()
  writeFileSync(spec, 'uncommitted test')
  expect([...readController(d, pinned, sha).browser.keys()]).toEqual(['checks.json'])
  expect(readController(d, pinned, sha, undefined, true).browser.get('search.spec.ts.txt')).toBe(
    'reviewed test',
  )
  unlinkSync(spec)
  symlinkSync('../../nau.platform.yml', spec)
  const linked = commit()
  expect(() => readController(d, linked, sha)).toThrow('regular')
  unlinkSync(spec)
  unlinkSync(manifest)
  unlinkSync(profile)
  symlinkSync('../../nau.platform.yml', profile)
  const bad = commit()
  expect(() => readController(d, bad, sha)).toThrow('regular')
})

it('stages browser fixtures only for checks after tree verification and binds the same ticket to both gates', () => {
  const workflow = readFileSync('.github/workflows/jira-delivery.yml', 'utf8')
  const checks = workflow.split('\n  checks:\n')[1]!.split('\n  publish:\n')[0]!
  expect(workflow.match(/mode: checks/g)).toHaveLength(1)
  expect(checks).toContain('mode: checks')
  expect(checks).toMatch(/git write-tree[\s\S]+reviewed-baseline\.ts[\s\S]+pnpm test:e2e/)
  expect(workflow).toContain('JIRA_KEY: ${{ inputs.issue_key }}')
  expect(workflow.match(/scripts\/gate-cli\.ts/g)).toHaveLength(2)
  expect(readFileSync('.github/workflows/jira-intake.yml', 'utf8')).toMatch(
    /TARGET: \$\{\{ needs.intake.outputs.target \}\}\s+JIRA_KEY: \$\{\{ inputs.issue_key \}\}/,
  )
})

it('requires controller validation and pinned engine tests under the existing protected check', () => {
  const checks = callers(sha).find((file) => file.path.endsWith('/pr-checks.yml'))!.text
  expect(checks).toContain('name: Lint, type-check, unit tests, build')
  expect(checks).toContain('needs: validate')
  expect(checks).toContain('if: always()')
  expect(checks).toContain('test "$RESULT" = success')
  expect(checks).toContain('ref: ' + sha)
  expect(checks).toContain('pnpm test')
})
