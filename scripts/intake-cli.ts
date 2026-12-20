import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import {
  buildTicketV2,
  extractImageUrls,
  filterComments,
  sniffImage,
  type IssueComment,
  type TicketImage,
} from './intake.ts'
import { ticketFromIssueEvent } from './ticket.ts'

const MAX_IMAGES = 6
const MAX_IMAGE_BYTES = 5 * 1024 * 1024

const [eventPath, outDir] = process.argv.slice(2)
if (!eventPath || !outDir) {
  console.error('usage: node scripts/intake-cli.ts <github-event.json> <out-dir>')
  process.exit(2)
}

const env = (name: string) => {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set`)
  return value
}

const token = env('GITHUB_TOKEN')
const repo = env('GITHUB_REPOSITORY')
const api = process.env.GITHUB_API_URL ?? 'https://api.github.com'
const event = JSON.parse(readFileSync(eventPath, 'utf8'))
const base = ticketFromIssueEvent(event)

async function listComments(): Promise<IssueComment[]> {
  const all: IssueComment[] = []
  for (let page = 1; page <= 5; page++) {
    const res = await fetch(
      `${api}/repos/${repo}/issues/${base.number}/comments?per_page=100&page=${page}`,
      { headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' } },
    )
    if (!res.ok) throw new Error(`comments: HTTP ${res.status}`)
    const batch = (await res.json()) as IssueComment[]
    all.push(...batch)
    if (batch.length < 100) break
  }
  return all
}

async function download(url: string): Promise<Uint8Array | null> {
  // The token is only sent to github.com; fetch drops it on the redirect to storage.
  const headers: Record<string, string> =
    new URL(url).hostname === 'github.com' ? { authorization: `Bearer ${token}` } : {}
  const res = await fetch(url, { headers, redirect: 'follow' })
  if (!res.ok) return null
  if (Number(res.headers.get('content-length') ?? 0) > MAX_IMAGE_BYTES) return null
  const bytes = new Uint8Array(await res.arrayBuffer())
  return bytes.length <= MAX_IMAGE_BYTES ? bytes : null
}

const comments = filterComments(await listComments(), {
  requester: base.requester,
  botLogin: `${process.env.APP_SLUG ?? 'ai-delivery-agent'}[bot]`,
  cutoff: event.issue.updated_at,
})

const sources = [
  { from: 'issue', text: event.issue.body ?? '' },
  ...comments.map((c) => ({ from: c.url, text: c.body })),
]
const images: TicketImage[] = []
mkdirSync(`${outDir}/images`, { recursive: true })
for (const { from, text } of sources) {
  for (const url of extractImageUrls(text)) {
    if (images.length >= MAX_IMAGES) break
    const bytes = await download(url).catch(() => null)
    const type = bytes ? sniffImage(bytes) : null
    if (!bytes || !type) {
      console.log(`Skipped image (not a supported image or too large): ${url}`)
      continue
    }
    const path = `images/img-${images.length + 1}.${type}`
    writeFileSync(`${outDir}/${path}`, bytes)
    images.push({ path: `.agent/input/${path}`, sourceUrl: url, from })
  }
}

const ticket = buildTicketV2(base, comments, images, {
  approvedBy: event.sender?.login ?? '',
  approvedAt: event.issue.updated_at,
  baseSha: env('BASE_SHA'),
  workflowRun: `${process.env.GITHUB_SERVER_URL}/${repo}/actions/runs/${process.env.GITHUB_RUN_ID}`,
})
writeFileSync(`${outDir}/ticket.json`, JSON.stringify(ticket, null, 2))
console.log(`Ticket ${ticket.id}: ${comments.length} comment(s), ${images.length} image(s)`)
