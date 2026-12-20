import type { GateResult } from './gate.ts'
import type { Ticket } from './ticket.ts'

export interface AgentResult {
  decision: 'implement' | 'needs_info' | 'out_of_scope'
  summary: string
  acceptance_criteria: string[]
  changes: string[]
  questions: string[]
  notes: string[]
  not_verified: string[]
}

export type Outcome = 'pr' | 'pr_draft' | 'needs_info' | 'out_of_scope' | 'blocked' | 'failed'

export interface CheckResult {
  name: string
  passed: boolean
}

export interface RunInfo {
  model: string
  runUrl: string
  runtime?: string
  cliVersion?: string
  turns?: number | null
  costUsd?: number | null
  durationMs?: number | null
  modelRequests?: number | null
  baseSha?: string
  createdAt?: string
  issueUrl?: string
  prUrl?: string | null
}

export interface RunRecord extends RunInfo {
  ticket: string
  decision: AgentResult['decision'] | null
  outcome: Outcome
  reason: string
  risk: GateResult['level']
  checks: CheckResult[]
}

const num = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null

// Fields printed by the agent CLI with --output-format json; anything else is ignored.
export function parseCliOutput(
  raw: string | null,
): Pick<RunInfo, 'turns' | 'costUsd' | 'durationMs'> {
  if (!raw) return { turns: null, costUsd: null, durationMs: null }
  try {
    const data = JSON.parse(raw) as Record<string, unknown>
    return {
      turns: num(data.num_turns),
      costUsd: num(data.total_cost_usd),
      durationMs: num(data.duration_ms),
    }
  } catch {
    return { turns: null, costUsd: null, durationMs: null }
  }
}

// Counts the requests the model proxy forwarded, from its JSON log lines.
export function countModelRequests(raw: string | null): number | null {
  if (!raw) return null
  return raw.split('\n').filter((line) => {
    try {
      return typeof (JSON.parse(line) as { request?: unknown }).request === 'number'
    } catch {
      return false
    }
  }).length
}

export function buildRunRecord(
  ticket: string,
  result: AgentResult | null,
  gate: GateResult | null,
  checks: CheckResult[],
  decision: { outcome: Outcome; reason: string },
  run: RunInfo,
): RunRecord {
  return {
    ticket,
    ...run,
    decision: result?.decision ?? null,
    outcome: decision.outcome,
    reason: decision.reason,
    risk: gate?.level ?? null,
    checks,
    prUrl: run.prUrl || null,
  }
}

function runLine(run: RunInfo): string {
  const parts = [
    `${run.runtime ?? 'agent'}${run.cliVersion ? ` ${run.cliVersion}` : ''}`,
    `model \`${run.model}\``,
    run.turns != null ? `${run.turns} turns` : '',
    run.modelRequests != null ? `${run.modelRequests} model requests` : '',
    run.costUsd != null ? `USD ${run.costUsd.toFixed(2)}` : '',
    run.durationMs != null ? `${Math.round(run.durationMs / 1000)} s` : '',
    run.baseSha ? `base \`${run.baseSha.slice(0, 7)}\`` : '',
  ]
  return parts.filter(Boolean).join(' · ')
}

const list = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []

export function parseAgentResult(raw: string | null): AgentResult | null {
  if (!raw) return null
  try {
    const data = JSON.parse(raw) as Record<string, unknown>
    if (!['implement', 'needs_info', 'out_of_scope'].includes(String(data.decision))) return null
    return {
      decision: data.decision as AgentResult['decision'],
      summary: typeof data.summary === 'string' ? data.summary : '',
      acceptance_criteria: list(data.acceptance_criteria),
      changes: list(data.changes),
      questions: list(data.questions),
      notes: list(data.notes),
      not_verified: list(data.not_verified),
    }
  } catch {
    return null
  }
}

export function parseChecks(raw: string | null): CheckResult[] {
  if (!raw) return []
  return raw
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [name = '', code = '1'] = line.trim().split(/\s+/)
      return { name, passed: code === '0' }
    })
}

export function decide(
  result: AgentResult | null,
  gate: GateResult | null,
  checks: CheckResult[],
  leaked: boolean,
): { outcome: Outcome; reason: string } {
  if (leaked) return { outcome: 'blocked', reason: 'a secret value appeared in the agent output' }
  if (!result) return { outcome: 'failed', reason: 'the agent did not produce a valid result' }
  if (result.decision === 'needs_info')
    return { outcome: 'needs_info', reason: 'more information needed' }
  if (result.decision === 'out_of_scope') return { outcome: 'out_of_scope', reason: 'out of scope' }
  if (!gate || gate.level === null)
    return { outcome: 'failed', reason: 'the agent made no changes' }
  if (gate.level === 'R3')
    return { outcome: 'blocked', reason: 'the change touches a blocked area' }
  if (checks.some((c) => !c.passed)) return { outcome: 'pr_draft', reason: 'checks failed' }
  if (gate.level === 'R2') return { outcome: 'pr_draft', reason: 'needs developer triage' }
  return { outcome: 'pr', reason: 'ready for review' }
}

const bullets = (items: string[]) => items.map((i) => `- ${i}`).join('\n')
const quote = (text: string) =>
  text
    .split('\n')
    .map((l) => `> ${l}`)
    .join('\n')

function section(title: string, items: string[]): string {
  return items.length ? `### ${title}\n\n${bullets(items)}\n` : ''
}

export function buildPrBody(
  ticket: Ticket,
  result: AgentResult,
  gate: GateResult,
  checks: CheckResult[],
  outcome: Outcome,
  run: RunInfo,
): string {
  const request = [ticket.description, ticket.currentBehaviour, ticket.expectedResult]
    .filter(Boolean)
    .join('\n\n')
  const checkLines = checks.map((c) => `${c.passed ? '✅' : '❌'} \`pnpm ${c.name}\``)

  return `Closes #${ticket.number}

${outcome === 'pr_draft' ? '> [!WARNING]\n> Draft: a developer must look at this before review. See risk and checks below.\n' : ''}
## Request

**${ticket.title}** - requested by @${ticket.requester}${ticket.team ? ` (${ticket.team})` : ''}

${quote(request || '(no description)')}

## Summary

${result.summary}

${section('Acceptance criteria', result.acceptance_criteria)}
${section('Changes', result.changes)}
## Risk: ${gate.level}

${bullets(gate.reasons)}

${gate.files.length} files, ${gate.linesChanged} lines changed.

## Checks

${checkLines.join('\n') || 'Not run.'}

${section('Notes', result.notes)}
${section('Not verified', result.not_verified)}
---

${runLine(run)} · [pipeline run](${run.runUrl})

Generated by the AI delivery pipeline. The agent can't approve or merge this PR.
`.replace(/\n{3,}/g, '\n\n')
}

export function buildIssueComment(
  outcome: Outcome,
  reason: string,
  result: AgentResult | null,
  gate: GateResult | null,
  run: RunInfo,
  prUrl: string,
): string {
  const footer = `\n\n---\n\n[agent run](${run.runUrl})`
  switch (outcome) {
    case 'pr':
      return `I've made the change: ${prUrl}\n\n${result?.summary ?? ''}\n\nRisk ${gate?.level}. A developer will review it.${footer}`
    case 'pr_draft':
      return `I've prepared a change, but it needs a developer before review (${reason}): ${prUrl}\n\n${result?.summary ?? ''}${footer}`
    case 'needs_info':
      return `I need a bit more information before I can make this change:\n\n${bullets(result?.questions ?? [])}\n\nPlease edit the issue or reply here, then a maintainer will re-add the \`ai-pilot\` label.${footer}`
    case 'out_of_scope':
      return `I can't make this change automatically.\n\n${result?.summary ?? ''}\n\n${bullets(result?.notes ?? [])}\n\nA developer needs to pick this up.${footer}`
    case 'blocked':
      return `I can't open a pull request for this: ${reason}.\n\n${bullets(gate?.reasons.filter((r) => r.startsWith('R3')) ?? [])}\n\nA developer needs to pick this up.${footer}`
    case 'failed':
      return `I couldn't complete this ticket (${reason}). A developer needs to look at the run.${footer}`
  }
}
