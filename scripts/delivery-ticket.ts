import type { TicketV2 } from './intake.ts'
import type { parseJiraIssue } from './jira.ts'

export type JiraIssue = ReturnType<typeof parseJiraIssue>

interface Request {
  title: string
  description: string
  type: string
  acceptanceCriteria: string[]
  revision: string
}

export type DeliveryTicket = Request &
  (
    | (TicketV2 & { requestedTarget: 'ai-delivery-sandbox' })
    | {
        source: 'jira'
        id: string
        requestedTarget: string | null
        comments: []
        images: []
      }
  )

export function deliveryTicket(ticket: TicketV2 | JiraIssue): DeliveryTicket {
  if (ticket.source === 'github-issue') {
    return {
      ...ticket,
      revision: ticket.provenance.approvedAt,
      acceptanceCriteria: ticket.expectedResult ? [ticket.expectedResult] : [],
      requestedTarget: 'ai-delivery-sandbox',
    }
  }

  return {
    source: 'jira',
    id: ticket.key,
    title: ticket.title,
    description: ticket.description,
    type: ticket.requestType,
    acceptanceCriteria: ticket.acceptanceCriteria,
    revision: ticket.updated,
    requestedTarget: ticket.requestedTarget,
    comments: [],
    images: [],
  }
}
