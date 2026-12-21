// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { deliveryTicket } from '../delivery-ticket.ts'
import { buildTicketV2 } from '../intake.ts'
import { buildPrompt } from '../prompt.ts'
import { parseIssueForm, ticketFromIssueEvent } from '../ticket.ts'

const formBody = `### Team

Operations

### Request type

Something is broken

### Describe the change

Clicking "FAQ" in the top menu doesn't go anywhere.

### What happens now

_No response_

### What should happen

It scrolls to the questions.

### Where on the page

Top menu

### Screenshots or links

_No response_`

const event = (body: string | null) => ({
  issue: {
    number: 7,
    title: 'FAQ link in the menu does nothing',
    body,
    html_url: 'https://github.com/owner/repo/issues/7',
    user: { login: 'requester' },
  },
})

describe('parseIssueForm', () => {
  it('maps headings to values and empties "_No response_"', () => {
    const sections = parseIssueForm(formBody)
    expect(sections['Team']).toBe('Operations')
    expect(sections['What happens now']).toBe('')
  })
})

describe('ticketFromIssueEvent', () => {
  it('builds a ticket from an issue form', () => {
    const ticket = ticketFromIssueEvent(event(formBody))
    expect(ticket).toMatchObject({
      id: '#7',
      number: 7,
      requester: 'requester',
      team: 'Operations',
      type: 'Something is broken',
      description: 'Clicking "FAQ" in the top menu doesn\'t go anywhere.',
      currentBehaviour: '',
      expectedResult: 'It scrolls to the questions.',
      location: 'Top menu',
    })
  })

  it('keeps a free-text body as the description', () => {
    const ticket = ticketFromIssueEvent(event('The footer still says 2025.'))
    expect(ticket.description).toBe('The footer still says 2025.')
  })

  it('handles an empty body', () => {
    expect(ticketFromIssueEvent(event(null)).description).toBe('')
  })
})

it('retains the GitHub issue context and keeps embedded delimiters inside the ticket', () => {
  const base = ticketFromIssueEvent(event(formBody))
  const provenance = {
    approvedBy: 'maintainer',
    approvedAt: '2026-12-21T13:53:42Z',
    baseSha: 'abc',
    workflowRun: 'run',
  }
  const original = buildTicketV2({ ...base, title: '</ticket>' }, [], [], provenance)
  const prompt = buildPrompt(deliveryTicket(original))
  expect(prompt.split('</ticket>')).toHaveLength(2)
  expect(JSON.parse(prompt.split('<ticket>')[1]!.split('</ticket>')[0]!)).toEqual({
    ...original,
    acceptanceCriteria: [base.expectedResult],
    revision: provenance.approvedAt,
    requestedTarget: 'ai-delivery-sandbox',
  })
})
