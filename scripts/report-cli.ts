import { existsSync, readFileSync } from 'node:fs'
import type { GateResult } from './gate.ts'
import {
  buildIssueComment,
  buildPrBody,
  buildRunRecord,
  countModelRequests,
  decide,
  parseAgentResult,
  parseChecks,
  parseCliOutput,
  type Outcome,
  type RunInfo,
} from './report.ts'
import type { Ticket } from './ticket.ts'

const dir = process.env.AGENT_DIR ?? '.agent'
const read = (name: string) =>
  existsSync(`${dir}/${name}`) ? readFileSync(`${dir}/${name}`, 'utf8') : null
const readJson = <T>(name: string): T | null => {
  const raw = read(name)
  return raw ? (JSON.parse(raw) as T) : null
}

const ticket = readJson<Ticket>('ticket.json')
const result = parseAgentResult(read('result.json'))
const gate = readJson<GateResult>('gate.json')
const checks = parseChecks(read('checks.txt'))
const run: RunInfo = {
  model: process.env.AGENT_MODEL ?? 'unknown',
  runUrl: `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`,
  runtime: 'claude-code',
  cliVersion: process.env.AGENT_CLI_VERSION,
  ...parseCliOutput(read('agent-run.json')),
  modelRequests: countModelRequests(read('proxy-log.jsonl')),
  baseSha: process.env.BASE_SHA,
  createdAt: process.env.CREATED_AT,
  issueUrl: process.env.ISSUE_URL,
  prUrl: process.env.PR_URL,
}

const decision = decide(result, gate, checks, false)
const { outcome, reason } = decision

switch (process.argv[2]) {
  case 'outcome':
    process.stdout.write(outcome)
    break
  case 'level':
    process.stdout.write(gate?.level ?? '')
    break
  case 'pr-body':
    if (!ticket || !result || !gate) throw new Error('missing ticket, result or gate')
    process.stdout.write(buildPrBody(ticket, result, gate, checks, outcome, run))
    break
  case 'comment':
    process.stdout.write(
      buildIssueComment(
        (process.env.OUTCOME as Outcome | undefined) ?? outcome,
        reason,
        result,
        gate,
        run,
        process.env.PR_URL ?? '',
      ),
    )
    break
  case 'run-json':
    process.stdout.write(
      JSON.stringify(
        buildRunRecord(ticket?.id ?? '', result, gate, checks, decision, run),
        null,
        2,
      ),
    )
    break
  default:
    console.error('usage: node scripts/report-cli.ts outcome|level|pr-body|comment|run-json')
    process.exit(2)
}
