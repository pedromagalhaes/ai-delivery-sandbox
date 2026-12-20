export interface Ticket {
  source: 'github-issue'
  id: string
  number: number
  url: string
  title: string
  requester: string
  team: string
  type: string
  description: string
  currentBehaviour: string
  expectedResult: string
  location: string
  attachments: string
}

interface IssueEvent {
  issue: {
    number: number
    title: string
    body: string | null
    html_url: string
    user: { login: string }
  }
}

// Headings rendered by .github/ISSUE_TEMPLATE/change-request.yml.
const FIELDS: Record<string, keyof Ticket> = {
  Team: 'team',
  'Request type': 'type',
  'Describe the change': 'description',
  'What happens now': 'currentBehaviour',
  'What should happen': 'expectedResult',
  'Where on the page': 'location',
  'Screenshots or links': 'attachments',
}

export function parseIssueForm(body: string): Record<string, string> {
  const sections: Record<string, string> = {}
  const parts = body.split(/^###\s+/m).slice(1)
  for (const part of parts) {
    const [heading = '', ...rest] = part.split('\n')
    const value = rest.join('\n').trim()
    sections[heading.trim()] = value === '_No response_' ? '' : value
  }
  return sections
}

export function ticketFromIssueEvent(event: IssueEvent): Ticket {
  const { issue } = event
  const body = issue.body ?? ''
  const sections = parseIssueForm(body)
  const hasForm = Object.keys(sections).some((heading) => heading in FIELDS)

  const ticket: Ticket = {
    source: 'github-issue',
    id: `#${issue.number}`,
    number: issue.number,
    url: issue.html_url,
    title: issue.title,
    requester: issue.user.login,
    team: '',
    type: '',
    description: hasForm ? '' : body.trim(),
    currentBehaviour: '',
    expectedResult: '',
    location: '',
    attachments: '',
  }

  for (const [heading, value] of Object.entries(sections)) {
    const key = FIELDS[heading]
    if (key) (ticket as unknown as Record<string, string>)[key] = value
  }
  return ticket
}
