import { lstatSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { collectLinks, isAllowedHref } from '../src/config/links.ts'
import type { GateResult } from './gate.ts'

// Static check of the patched content files: reads JSON, runs no code from the change.
const [gatePath] = process.argv.slice(2)
if (!gatePath) {
  console.error('usage: node scripts/content-links-cli.ts <gate.json>')
  process.exit(2)
}

const gate = JSON.parse(readFileSync(gatePath, 'utf8')) as GateResult
const problems: string[] = []
for (const file of readdirSync('src/content').filter((f) => f.endsWith('.json'))) {
  // Never follow a symlink out of the repository; the gate already blocks them.
  if (!lstatSync(`src/content/${file}`).isFile()) {
    problems.push(`src/content/${file} is not a regular file`)
    continue
  }
  try {
    const content = JSON.parse(readFileSync(`src/content/${file}`, 'utf8'))
    for (const [path, href] of collectLinks(content, file)) {
      if (!isAllowedHref(href)) problems.push(`link not allowed in ${path}: ${href}`)
    }
  } catch {
    problems.push(`src/content/${file} is not valid JSON`)
  }
}

if (problems.length > 0 && gate.level !== null) {
  gate.level = 'R3'
  gate.reasons.push(...problems.map((p) => `R3: ${p}`))
  writeFileSync(gatePath, JSON.stringify(gate, null, 2))
}
console.log(problems.length ? problems.join('\n') : 'Content links: ok')
