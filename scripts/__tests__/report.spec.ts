// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { GateResult } from '../gate.ts'
import {
  buildIssueComment,
  buildPrBody,
  buildRunRecord,
  countModelRequests,
  decide,
  parseAgentResult,
  parseChecks,
  parseCliOutput,
  type AgentResult,
} from '../report.ts'
import type { Ticket } from '../ticket.ts'

const result: AgentResult = {
  decision: 'implement',
  summary: 'The FAQ link now scrolls to the questions.',
  acceptance_criteria: ['Clicking FAQ scrolls to the FAQ section'],
  changes: ['src/sections/FaqSection.vue: section id is now "faq"'],
  questions: [],
  notes: [],
  not_verified: ['Real phone'],
}

const gate = (level: GateResult['level'], reasons: string[] = []): GateResult => ({
  level,
  reasons,
  files: ['src/sections/FaqSection.vue'],
  linesChanged: 2,
})

const passing = [{ name: 'test', passed: true }]
const run = { model: 'test-model', runUrl: 'https://example.com/run/1' }

const ticket: Ticket = {
  source: 'github-issue',
  id: '#7',
  number: 7,
  url: 'https://github.com/owner/repo/issues/7',
  title: 'FAQ link in the menu does nothing',
  requester: 'requester',
  team: 'Operations',
  type: 'Something is broken',
  description: 'Clicking FAQ does nothing.',
  currentBehaviour: '',
  expectedResult: '',
  location: '',
  attachments: '',
}

describe('parseAgentResult', () => {
  it('rejects missing, invalid or unknown decisions', () => {
    expect(parseAgentResult(null)).toBeNull()
    expect(parseAgentResult('not json')).toBeNull()
    expect(parseAgentResult('{"decision":"merge"}')).toBeNull()
  })

  it('fills missing lists', () => {
    expect(parseAgentResult('{"decision":"needs_info","questions":["Which form?"]}')).toMatchObject(
      {
        decision: 'needs_info',
        questions: ['Which form?'],
        notes: [],
      },
    )
  })
})

describe('parseChecks', () => {
  it('reads exit codes', () => {
    expect(parseChecks('lint 0\ntest 1\n')).toEqual([
      { name: 'lint', passed: true },
      { name: 'test', passed: false },
    ])
  })
})

describe('decide', () => {
  it('blocks when a secret leaked, whatever else happened', () => {
    expect(decide(result, gate('R0'), passing, true).outcome).toBe('blocked')
  })

  it('fails without a valid agent result', () => {
    expect(decide(null, gate('R1'), passing, false).outcome).toBe('failed')
  })

  it('passes through needs_info and out_of_scope', () => {
    expect(decide({ ...result, decision: 'needs_info' }, gate(null), [], false).outcome).toBe(
      'needs_info',
    )
    expect(decide({ ...result, decision: 'out_of_scope' }, gate(null), [], false).outcome).toBe(
      'out_of_scope',
    )
  })

  it('fails when the agent claims to implement but changed nothing', () => {
    expect(decide(result, gate(null), [], false).outcome).toBe('failed')
  })

  it('blocks R3', () => {
    expect(decide(result, gate('R3'), passing, false).outcome).toBe('blocked')
  })

  it('opens a draft for R2 or failing checks', () => {
    expect(decide(result, gate('R2'), passing, false).outcome).toBe('pr_draft')
    expect(decide(result, gate('R1'), [{ name: 'test', passed: false }], false).outcome).toBe(
      'pr_draft',
    )
  })

  it('opens a PR for R0/R1 with passing checks', () => {
    expect(decide(result, gate('R1'), passing, false).outcome).toBe('pr')
  })
})

describe('buildPrBody', () => {
  it('links the issue and includes risk, checks and run', () => {
    const body = buildPrBody(
      ticket,
      result,
      gate('R1', ['R1: code change in allowed paths']),
      passing,
      'pr',
      run,
    )
    expect(body).toContain('Closes #7')
    expect(body).toContain('## Risk: R1')
    expect(body).toContain('✅ `pnpm test`')
    expect(body).toContain('test-model')
    expect(body).not.toContain('Draft:')
  })

  it('warns on drafts', () => {
    expect(buildPrBody(ticket, result, gate('R2'), passing, 'pr_draft', run)).toContain('Draft:')
  })
})

describe('buildIssueComment', () => {
  it('lists the questions for needs_info', () => {
    const comment = buildIssueComment(
      'needs_info',
      '',
      { ...result, decision: 'needs_info', questions: ['Which form?'] },
      null,
      run,
      '',
    )
    expect(comment).toContain('- Which form?')
  })

  it('links the PR', () => {
    expect(
      buildIssueComment('pr', '', result, gate('R1'), run, 'https://github.com/o/r/pull/8'),
    ).toContain('https://github.com/o/r/pull/8')
  })
})

describe('run record', () => {
  it('reads only known fields from the CLI output', () => {
    expect(
      parseCliOutput('{"num_turns":12,"total_cost_usd":0.42,"duration_ms":61000,"extra":"x"}'),
    ).toEqual({ turns: 12, costUsd: 0.42, durationMs: 61000 })
    expect(parseCliOutput('not json')).toEqual({ turns: null, costUsd: null, durationMs: null })
    expect(parseCliOutput('{"num_turns":"12"}').turns).toBeNull()
  })

  it('counts forwarded requests in the proxy log', () => {
    const log = [
      '{"listening":8080}',
      '{"path":"/v1/messages","status":200,"request":1}',
      '{"path":"/v1/files","status":403,"error":"not allowed"}',
      '{"path":"/v1/messages","status":200,"request":2}',
      'garbage',
    ].join('\n')
    expect(countModelRequests(log)).toBe(2)
    expect(countModelRequests(null)).toBeNull()
  })

  it('records decision, risk and checks', () => {
    const record = buildRunRecord(
      '#7',
      result,
      gate('R1'),
      passing,
      { outcome: 'pr', reason: 'ready for review' },
      { ...run, runtime: 'claude-code', turns: 3 },
    )
    expect(record).toMatchObject({
      ticket: '#7',
      decision: 'implement',
      outcome: 'pr',
      risk: 'R1',
      runtime: 'claude-code',
      turns: 3,
    })
  })

  it('records when the run happened and links its issue and PR', () => {
    const base = {
      ...run,
      createdAt: '2026-12-20T13:00:00Z',
      issueUrl: 'https://github.com/o/r/issues/7',
    }
    const decision = { outcome: 'pr' as const, reason: 'ready for review' }
    const withPr = buildRunRecord('#7', result, gate('R1'), passing, decision, {
      ...base,
      prUrl: 'https://github.com/o/r/pull/8',
    })
    expect(withPr).toMatchObject({
      createdAt: '2026-12-20T13:00:00Z',
      issueUrl: 'https://github.com/o/r/issues/7',
      prUrl: 'https://github.com/o/r/pull/8',
    })
    const noPr = buildRunRecord('#7', result, gate('R1'), passing, decision, { ...base, prUrl: '' })
    expect(noPr.prUrl).toBeNull()
  })

  it('shows the run details in the PR body', () => {
    const body = buildPrBody(ticket, result, gate('R1'), passing, 'pr', {
      ...run,
      runtime: 'claude-code',
      cliVersion: '2.1.352',
      turns: 9,
      costUsd: 0.3,
      baseSha: 'abcdef1234567',
    })
    expect(body).toContain('claude-code 2.1.352 · model `test-model` · 9 turns · USD 0.30')
    expect(body).toContain('base `abcdef1`')
  })
})
