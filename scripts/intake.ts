import type { Ticket } from './ticket.ts'

export interface IssueComment {
  id: number
  html_url: string
  body: string | null
  created_at: string
  updated_at: string
  author_association: string
  user: { login: string; type: string } | null
}

export interface TicketComment {
  author: string
  role: 'requester' | 'maintainer' | 'bot'
  createdAt: string
  url: string
  body: string
}

export interface TicketImage {
  path: string
  sourceUrl: string
  from: string
}

export interface Provenance {
  approvedBy: string
  approvedAt: string
  baseSha: string
  workflowRun: string
}

export interface TicketV2 extends Ticket {
  version: 2
  comments: TicketComment[]
  images: TicketImage[]
  provenance: Provenance
}

const MAINTAINER = new Set(['OWNER', 'MEMBER', 'COLLABORATOR'])

// Only comments that existed, unedited, when the label was added are part of what was approved.
export function filterComments(
  comments: IssueComment[],
  options: { requester: string; botLogin: string; cutoff: string },
): TicketComment[] {
  const cutoff = Date.parse(options.cutoff)
  return comments.flatMap((comment): TicketComment[] => {
    const login = comment.user?.login ?? ''
    if (Date.parse(comment.updated_at) > cutoff) return []
    let role: TicketComment['role'] | null = null
    if (login === options.botLogin) role = 'bot'
    else if (MAINTAINER.has(comment.author_association)) role = 'maintainer'
    else if (login === options.requester) role = 'requester'
    if (!role) return []
    return [
      {
        author: login,
        role,
        createdAt: comment.created_at,
        url: comment.html_url,
        body: (comment.body ?? '').trim(),
      },
    ]
  })
}

const IMAGE_URL =
  /https:\/\/(?:github\.com\/user-attachments\/assets\/[A-Za-z0-9-]+|(?:private-user-images|user-images)\.githubusercontent\.com\/[^\s)"'<>]+)/g

export function extractImageUrls(text: string): string[] {
  return [...new Set(text.match(IMAGE_URL) ?? [])]
}

export function sniffImage(bytes: Uint8Array): 'png' | 'jpg' | 'gif' | 'webp' | null {
  const starts = (...sig: number[]) => sig.every((b, i) => bytes[i] === b)
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'png'
  if (starts(0xff, 0xd8, 0xff)) return 'jpg'
  if (starts(0x47, 0x49, 0x46, 0x38)) return 'gif'
  if (starts(0x52, 0x49, 0x46, 0x46) && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP')
    return 'webp'
  return null
}

export function buildTicketV2(
  base: Ticket,
  comments: TicketComment[],
  images: TicketImage[],
  provenance: Provenance,
): TicketV2 {
  return { ...base, version: 2, comments, images, provenance }
}
