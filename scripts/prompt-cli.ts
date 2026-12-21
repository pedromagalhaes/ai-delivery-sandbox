import { readFileSync } from 'node:fs'
import { buildPrompt } from './prompt.ts'
import type { TicketV2 } from './intake.ts'
import { deliveryTicket } from './delivery-ticket.ts'

const [ticketPath] = process.argv.slice(2)
if (!ticketPath) {
  console.error('usage: node scripts/prompt-cli.ts <ticket.json>')
  process.exit(2)
}

const ticket = JSON.parse(readFileSync(ticketPath, 'utf8')) as TicketV2
if (ticket.source !== 'github-issue' || ticket.version !== 2)
  throw new Error('Expected GitHub intake')
process.stdout.write(buildPrompt(deliveryTicket(ticket)))
