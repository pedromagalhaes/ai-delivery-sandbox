import { lstatSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { parsePlatform } from './platform.ts'

type Platform = ReturnType<typeof parsePlatform>
type BrowserCheck = { target: string; ticket: string; spec: string; coverage: string }
const directory = fileURLToPath(new URL('../policy/browser', import.meta.url))

const specName = /^[a-z0-9][a-z0-9-]{0,62}\.spec\.ts$/

export function parseBrowserChecks(raw: string, platform: Platform): BrowserCheck[] {
  const invalid = () => {
    throw new Error('Invalid browser check manifest')
  }
  if (Buffer.byteLength(raw) > 65536) invalid()
  let rows
  try {
    rows = JSON.parse(raw)
  } catch {
    return invalid()
  }
  if (!Array.isArray(rows) || !rows.length || rows.length > 100) invalid()
  const seen = new Set<string>()
  for (const row of rows) {
    if (!row || Object.keys(row).sort().join() !== 'coverage,spec,target,ticket') invalid()
    const { target, ticket, spec, coverage } = row
    const config = platform.repositories.get(target)
    if (
      !config?.layout ||
      config.profile !== 'web' ||
      typeof ticket !== 'string' ||
      !ticket.startsWith(platform.jira.project + '-') ||
      !/^[1-9]\d{0,9}$/.test(ticket.slice(platform.jira.project.length + 1)) ||
      seen.has(ticket) ||
      typeof spec !== 'string' ||
      !specName.test(spec) ||
      typeof coverage !== 'string' ||
      !coverage.trim() ||
      coverage.length > 1024 ||
      /[<>\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(coverage)
    )
      invalid()
    seen.add(ticket)
  }
  return rows
}

export function browserChecks(platform: Platform) {
  const folder = lstatSync(directory, { throwIfNoEntry: false })
  if (!folder) return []
  if (!folder.isDirectory()) throw new Error('Invalid browser check directory')
  const manifest = join(directory, 'checks.json')
  const stat = lstatSync(manifest)
  if (!stat.isFile() || stat.size > 65536) throw new Error('Invalid browser check manifest')
  return parseBrowserChecks(readFileSync(manifest, 'utf8'), platform)
}

export function installBrowserCheck(root: string, check: BrowserCheck) {
  if (!specName.test(check.spec)) throw new Error('Invalid browser check')
  const dest = join(root, 'e2e')
  const source = join(directory, check.spec + '.txt')
  if (!lstatSync(dest).isDirectory() || !lstatSync(source).isFile())
    throw new Error('Invalid browser check')
  writeFileSync(join(dest, 'nau-' + check.spec), readFileSync(source), { flag: 'wx' })
}
