import { createServer } from 'node:http'
import { agentProfile } from './agent-profiles.ts'
import { tools } from './workspace-tools.ts'

const model = agentProfile('codex').model
const inputPrice = 1.75
const cachedPrice = 0.175
const outputPrice = 14
const million = 1_000_000

function validItem(item: Record<string, unknown>) {
  switch (item.type) {
    case 'message':
      return (
        Array.isArray(item.content) &&
        item.content.every(
          (part) =>
            ['input_text', 'output_text'].includes(part?.type) && typeof part.text === 'string',
        )
      )
    case 'function_call':
      return item.namespace === 'mcp__nau' && tools.some((tool) => tool.name === item.name)
    case 'function_call_output':
      return (
        typeof item.output === 'string' ||
        (Array.isArray(item.output) &&
          item.output.every((part) => part?.type === 'input_text' && typeof part.text === 'string'))
      )
    case 'reasoning':
      return typeof item.encrypted_content === 'string'
    default:
      return false
  }
}

export function codexRequest(body: string, remaining: number) {
  const data = JSON.parse(body)
  if (
    data.model !== model ||
    data.stream !== true ||
    !Array.isArray(data.input) ||
    !data.input.length ||
    !data.input.every(validItem) ||
    data.previous_response_id ||
    data.conversation ||
    data.background ||
    !data.tools?.some(
      (tool: Record<string, unknown>) => tool.type === 'namespace' && tool.name === 'mcp__nau',
    )
  )
    throw new Error('Invalid Codex request')
  // Only local functions are advertised, even when the CLI offers additional tools.
  const request = {
    model,
    stream: true,
    store: false,
    parallel_tool_calls: false,
    instructions: data.instructions,
    input: data.input,
    text: data.text,
    reasoning: { effort: 'low' },
    include: ['reasoning.encrypted_content'],
    tools: [
      {
        type: 'namespace',
        name: 'mcp__nau',
        description: 'NAU workspace tools',
        tools: tools.map((tool) => ({
          type: 'function',
          name: tool.name,
          description: tool.description,
          parameters: tool.inputSchema,
          strict: true,
        })),
      },
    ],
  }
  const bytes = Buffer.byteLength(JSON.stringify(request))
  const reserved = (bytes + 4096) * inputPrice
  const limit = Math.min(8192, Math.floor((remaining * million - reserved) / outputPrice))
  if (!Number.isFinite(limit) || limit < 256) throw new Error('Budget exhausted')
  return JSON.stringify({ ...request, max_output_tokens: limit })
}

export function codexCost(stream: string) {
  for (const line of stream.split('\n')) {
    if (!line.startsWith('data:') || line.slice(5).trim() === '[DONE]') continue
    const event = JSON.parse(line.slice(5))
    if (event.type !== 'response.completed') continue
    const usage = event.response?.usage
    const input = usage?.input_tokens
    const output = usage?.output_tokens
    const cached = usage?.input_tokens_details?.cached_tokens ?? 0
    if (
      ![input, output, cached].every((n) => Number.isSafeInteger(n) && n >= 0) ||
      cached > input ||
      input + output === 0
    )
      break
    return ((input - cached) * inputPrice + cached * cachedPrice + output * outputPrice) / million
  }
  throw new Error('Missing final usage')
}

interface Options {
  apiKey: string
  maxUsd: number
  maxRequests: number
  request?: typeof fetch
  log?: (event: Record<string, unknown>) => void
}

export function createCodexProxy({
  apiKey,
  maxUsd,
  maxRequests,
  request = fetch,
  log = (event) => console.log(JSON.stringify(event)),
}: Options) {
  if (
    !apiKey ||
    !Number.isFinite(maxUsd) ||
    maxUsd <= 0 ||
    !Number.isSafeInteger(maxRequests) ||
    maxRequests < 1
  )
    throw new Error('Invalid proxy limits')
  let spent = 0
  let served = 0
  let busy = false
  let stopped = false
  return createServer(async (req, res) => {
    const reject = (status: number) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: { message: 'Request refused by NAU' } }))
    }
    if (req.url !== '/v1/responses' || req.method !== 'POST' || req.headers['content-encoding'])
      return reject(403)
    if (busy || stopped || served >= maxRequests || spent >= maxUsd) return reject(429)
    busy = true
    let sent = false
    try {
      const chunks: Buffer[] = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 1024 * 1024) return reject(413)
        chunks.push(chunk)
      }
      const body = codexRequest(Buffer.concat(chunks).toString('utf8'), maxUsd - spent)
      sent = true
      served++
      const upstream = await request('https://api.openai.com/v1/responses', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(180000),
        headers: {
          authorization: 'Bearer ' + apiKey,
          'content-type': 'application/json',
          accept: 'text/event-stream',
        },
        body,
      })
      if (!upstream.ok || !upstream.body) throw new Error('Upstream refused')
      const parts: Buffer[] = []
      let length = 0
      for await (const chunk of upstream.body) {
        length += chunk.byteLength
        if (length > 8 * 1024 * 1024) throw new Error('Response too large')
        parts.push(Buffer.from(chunk))
      }
      const stream = Buffer.concat(parts)
      const usd = codexCost(stream.toString('utf8'))
      spent += usd
      log({ model, request: served, usd, spentUsd: spent })
      if (spent > maxUsd) return reject(429)
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end(stream)
    } catch {
      if (sent) {
        stopped = true
        log({ stopped: true, request: served })
      }
      reject(sent ? 502 : 403)
    } finally {
      busy = false
    }
  })
}
