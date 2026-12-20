import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import {
  evaluate,
  parseDiffLines,
  parseNameStatus,
  parseNumstat,
  parseRawModes,
  type FileChange,
  type Policy,
} from './gate.ts'

const [policyPath, outPath] = process.argv.slice(2)
if (!policyPath || !outPath) {
  console.error('usage: node scripts/gate-cli.ts <policy.json> <out.json>')
  process.exit(2)
}

const git = (...args: string[]) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 26 })

git('add', '-A')
const nameStatus = parseNameStatus(git('diff', '--cached', '--name-status', '--no-renames'))
const numstat = parseNumstat(git('diff', '--cached', '--numstat', '--no-renames'))
const modes = parseRawModes(git('diff', '--cached', '--raw', '--no-renames'))
const diffLines = parseDiffLines(git('diff', '--cached', '-U0', '--no-renames'))

const changes: FileChange[] = nameStatus.map((entry) => ({
  ...entry,
  added: numstat.get(entry.path)?.added ?? 0,
  deleted: numstat.get(entry.path)?.deleted ?? 0,
  addedLines: diffLines.added.get(entry.path) ?? [],
  deletedLines: diffLines.deleted.get(entry.path) ?? [],
  mode: modes.get(entry.path),
}))

const policy = JSON.parse(readFileSync(policyPath, 'utf8')) as Policy
const result = evaluate(policy, changes)

writeFileSync(outPath, JSON.stringify(result, null, 2))
console.log(`Gate: ${result.level ?? 'no changes'}`)
for (const reason of result.reasons) console.log(`  - ${reason}`)
