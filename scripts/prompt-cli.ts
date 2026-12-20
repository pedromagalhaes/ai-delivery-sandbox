import { readFileSync } from 'node:fs'
import { buildPrompt } from './prompt.ts'
import type { Ticket } from './ticket.ts'

const [ticketPath] = process.argv.slice(2)
if (!ticketPath) {
  console.error('usage: node scripts/prompt-cli.ts <ticket.json>')
  process.exit(2)
}

process.stdout.write(buildPrompt(JSON.parse(readFileSync(ticketPath, 'utf8')) as Ticket))
