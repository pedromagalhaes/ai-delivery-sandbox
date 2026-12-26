import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseBrowserChecks } from './browser-check.ts'
import { parsePlatform } from './platform.ts'

const root = fileURLToPath(new URL('../', import.meta.url))
const templates = join(root, 'controller/workflows')
const sha = /^[a-f0-9]{40}$/

export function callers(revision: string) {
  if (!sha.test(revision)) throw new Error('Expected a full engine commit')
  return readdirSync(templates).map((file) => ({
    path: '.github/workflows/' + file,
    text: readFileSync(join(templates, file), 'utf8').replaceAll('ENGINE_REVISION', revision),
  }))
}

function git(cwd: string, ...args: string[]) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe', maxBuffer: 65536 })
}

export function readController(
  dir: string,
  revision: string,
  engine: string,
  repository?: string,
  includeSpecs = false,
) {
  if (!sha.test(revision) || git(dir, 'rev-parse', 'HEAD').trim() !== revision)
    throw new Error('Controller revision mismatch')
  function regular(path: string) {
    if (!git(dir, 'ls-tree', revision, '--', path).startsWith('100644 blob '))
      throw new Error('Expected regular controller file')
  }
  function file(path: string) {
    regular(path)
    return git(dir, 'show', revision + ':' + path)
  }
  for (const caller of callers(engine)) {
    if (file(caller.path) !== caller.text) throw new Error('Workflow or engine pin mismatch')
  }
  const config = file('nau.platform.yml')
  const platform = parsePlatform(config)
  if (repository && platform.repository !== repository)
    throw new Error('Controller identity mismatch')
  const profiles = new Map<string, string>()
  for (const { layout } of platform.repositories.values()) {
    if (layout) profiles.set(layout + '.json', file('policy/profiles/' + layout + '.json'))
  }
  const browser = new Map<string, string>()
  if (git(dir, 'ls-tree', revision, '--', 'policy/browser')) {
    const raw = file('policy/browser/checks.json')
    browser.set('checks.json', raw)
    for (const { spec } of parseBrowserChecks(raw, platform)) {
      if (browser.has(spec + '.txt')) continue
      if (!includeSpecs) {
        regular('policy/browser/' + spec)
        continue
      }
      const source = file('policy/browser/' + spec)
      if (!source.trim() || source.includes('\0')) throw new Error('Empty or invalid browser test')
      browser.set(spec + '.txt', source)
    }
  }
  return { config, profiles, browser }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, destination] = process.argv.slice(2)
  const revision = git(root, 'rev-parse', 'HEAD').trim()
  if (mode === 'create' && destination) {
    if (git(root, 'status', '--porcelain').trim()) throw new Error('Use a clean engine checkout')
    mkdirSync(destination)
    mkdirSync(join(destination, '.github/workflows'), { recursive: true })
    for (const { path, text } of callers(revision))
      writeFileSync(join(destination, path), text, { flag: 'wx' })
    for (const file of ['nau.platform.yml', 'README.md'])
      writeFileSync(join(destination, file), readFileSync(join(root, 'controller', file)), {
        flag: 'wx',
      })
  } else {
    const env = process.env
    if (
      !['bind', 'checks', 'check', 'review'].includes(mode ?? '') ||
      !env.GITHUB_WORKSPACE ||
      !env.GITHUB_REPOSITORY ||
      env.ENGINE_SHA !== revision
    )
      throw new Error('Unexpected engine revision or mode')
    if ((mode === 'bind' || mode === 'checks') && env.GITHUB_EVENT_NAME !== 'workflow_dispatch')
      throw new Error('Manual dispatch required')
    const { config, profiles, browser } = readController(
      join(env.GITHUB_WORKSPACE, 'controller-input'),
      env.GITHUB_SHA ?? '',
      revision,
      mode === 'check' ? undefined : env.GITHUB_REPOSITORY,
      mode === 'checks' || mode === 'check',
    )
    writeFileSync(join(root, 'nau.platform.yml'), config)
    if (browser.size) {
      const directory = join(root, 'policy/browser')
      mkdirSync(directory)
      for (const [name, source] of browser)
        if (name === 'checks.json' || mode === 'checks')
          writeFileSync(join(directory, name), source, { flag: 'wx' })
    }
    if (profiles.size) {
      const directory = join(root, 'policy/profiles')
      mkdirSync(directory)
      for (const [name, source] of profiles)
        writeFileSync(join(directory, name), source, { flag: 'wx' })
    }
  }
}
