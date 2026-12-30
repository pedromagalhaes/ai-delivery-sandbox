import {
  type UsageSample,
  forecastInput,
  compactionGoal,
  inputReserve,
  reservedInputTokens,
  workingBudget,
} from './codex-budget.ts'
import { refusals } from './codex-refusals.ts'
import { setTimeout as delay } from 'node:timers/promises'
import { createServer } from 'node:http'
import { agentProfile, codexModel } from './agent-profiles.ts'
import { tools } from './workspace-tools.ts'
import { compactHistory, deferOldReads, trimReadReasoning } from './codex-context.ts'

const model = agentProfile('codex').model
const { inputPrice, cachedPrice, outputPrice } = codexModel.usdPerMillion
const million = 1_000_000

export function codexReservation(body: string, outputTokens: number) {
  return (inputReserve(Buffer.byteLength(body)) + outputTokens * outputPrice) / million
}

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

class ReservationError extends Error {
  metrics: ContextMetrics
  constructor(metrics: ContextMetrics) {
    super('Budget exhausted')
    this.metrics = metrics
  }
}

interface ContextMetrics {
  requestBytes: number
  toolOutputBytes: number
  inputReserveMicroUsd: number
  outputTokenCap: number
  reservationShortfallMicroUsd?: number
}

export function codexRequest(body: string, remaining: number) {
  return prepareRequest(body, remaining).body
}

function prepareRequest(
  body: string,
  remaining: number,
  previous?: ReadonlySet<string>,
  samples: UsageSample[] = [],
) {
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
  const context = compactHistory(data.input)
  // Only local functions are advertised, even when the CLI offers additional tools.
  const request = {
    model,
    stream: true,
    store: false,
    parallel_tool_calls: false,
    instructions: data.instructions,
    input: context.items,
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
  const serialize = (limit = 8192) => JSON.stringify({ ...request, max_output_tokens: limit })
  const size = () => Buffer.byteLength(serialize())
  const available = remaining * million
  const retained = deferOldReads(context.items, 0, previous)
  request.input = retained.input
  let deferred = retained.keys
  const initial = size()
  // Stateless callers cannot guarantee that omitted reads stay out of the next request.
  const budget = (bytes: number) => workingBudget(bytes, available, previous ? bytes : initial)
  let working = budget(initial)
  const initialGap = working.gap
  let plannedBytes = initial
  let trimmed = false
  let shortfall = 0
  let additionalBytesNeeded = 0
  if (!context.stalled && context.calls > 0 && working.cap < 1024) {
    const target = Math.ceil(
      (compactionGoal(samples) * outputPrice - working.room) / (inputPrice * (previous ? 2 : 1)),
    )
    const candidate = deferOldReads(retained.input, target)
    request.input = candidate.input
    plannedBytes = size()
    let reduced = budget(plannedBytes)
    if (previous && reduced.cap < 1024) {
      request.input = trimReadReasoning(candidate.input)
      plannedBytes = size()
      reduced = budget(plannedBytes)
      trimmed = reduced.cap >= 1024 && request.input !== candidate.input
    }
    if (reduced.cap >= 1024) {
      working = reduced
      deferred = new Set([...deferred, ...candidate.keys])
    } else {
      shortfall = reduced.gap
      additionalBytesNeeded = reduced.bytesToFit
      request.input = retained.input
    }
  }
  const nextReserveMicroUsd = Math.ceil(working.next)
  const finish = context.stalled || (context.calls > 0 && working.cap < 1024)
  if (finish) {
    Object.assign(request, {
      tool_choice: 'none',
      instructions:
        (request.instructions ?? '') +
        '\nReturn the final structured result now. No more tools. Never claim unverified work or report implement for an incomplete change. Include outstanding checks in not_verified. For incomplete work without a product question or policy blocker, return needs_info with needsInfoReason unspecified and questions=[]. Never invent questions.',
    })
  }
  const bytes = size()
  const reserved = inputReserve(bytes)
  const limit = Math.min(
    8192,
    !finish && context.calls > 0 ? working.cap : Math.floor((available - reserved) / outputPrice),
  )
  const metrics = {
    requestBytes: bytes,
    toolOutputBytes: request.input.reduce(
      (sum: number, item: Record<string, unknown>) =>
        item.type === 'function_call_output'
          ? sum + Buffer.byteLength(JSON.stringify(item.output))
          : sum,
      0,
    ),
    inputReserveMicroUsd: Math.ceil(reserved),
    outputTokenCap: Number.isFinite(limit) && limit >= 256 ? limit : 0,
  }
  if (!Number.isFinite(limit) || limit < 256) {
    throw new ReservationError({
      ...metrics,
      reservationShortfallMicroUsd: Math.ceil(reserved + 256 * outputPrice - available),
    })
  }
  return {
    body: serialize(limit),
    deferred,
    metrics,
    finish,
    diagnostics: context.calls
      ? {
          initialWorkingGapMicroUsd: initialGap,
          plannedWorkingBytes: plannedBytes,
          trimmedReadReasoning: trimmed,
          removedBytes:
            Buffer.byteLength(JSON.stringify(data.input)) -
            Buffer.byteLength(JSON.stringify(request.input)),
          deferredReads: deferred.size,
          retainedReads: retained.keys.size,
          ...(!finish && { nextReserveMicroUsd }),
          ...(shortfall && { workingShortfallMicroUsd: shortfall, additionalBytesNeeded }),
          repeatedReads: context.duplicates,
          finalReason: context.stalled ? 'no_progress' : finish ? 'budget' : 'none',
        }
      : {},
  }
}

const safeReasons = new Set([
  'max_output_tokens',
  'content_filter',
  'context_length_exceeded',
  'invalid_request_error',
  'invalid_api_key',
  'insufficient_quota',
  'rate_limit_exceeded',
  'model_not_found',
  'server_error',
  'internal_server_error',
  'service_unavailable',
  'overloaded',
  'request_timeout',
  'invalid_request',
  'invalid_value',
  'unsupported_parameter',
  'invalid_parameter',
  'invalid_encrypted_content',
  'invalid_prompt',
  'rate_limit_error',
  'model_overloaded',
  'insufficient_permissions',
])

function safeReason(...values: unknown[]) {
  return values.find((value) => typeof value === 'string' && safeReasons.has(value))
}

export class StreamFailure extends Error {
  category: 'response_failed' | 'response_incomplete' | 'response_error'
  reason: string

  constructor(category: StreamFailure['category'], reason: unknown) {
    super(category)
    this.category = category
    this.reason = typeof reason === 'string' && safeReasons.has(reason) ? reason : 'unknown'
  }
}

export function codexCost(stream: string) {
  return codexUsage(stream).usd
}

function codexUsage(stream: string) {
  let result:
    | { usd: number; inputTokens: number; cachedInputTokens: number; outputTokens: number }
    | undefined
  let eventName = ''
  for (const line of stream.split('\n')) {
    if (!line.trim()) eventName = ''
    if (line.startsWith('event:')) eventName = line.slice(6).trim()
    if (!line.startsWith('data:') || line.slice(5).trim() === '[DONE]') continue
    const event = JSON.parse(line.slice(5))
    if (event.type === 'response.failed' || eventName === 'response.failed')
      throw new StreamFailure(
        'response_failed',
        safeReason(event.response?.error?.code, event.response?.error?.type, event.error?.code),
      )
    if (event.type === 'response.incomplete' || eventName === 'response.incomplete')
      throw new StreamFailure('response_incomplete', event.response?.incomplete_details?.reason)
    if (event.type === 'error' || eventName === 'error')
      throw new StreamFailure(
        'response_error',
        safeReason(
          event.code,
          event.error?.code,
          event.error?.type,
          event.response?.error?.code,
          event.response?.error?.type,
        ),
      )
    if (event.type !== 'response.completed') continue
    const usage = event.response?.usage
    const input = usage?.input_tokens
    const output = usage?.output_tokens
    const cached = usage?.input_tokens_details?.cached_tokens ?? 0
    if (
      result !== undefined ||
      ![input, output, cached].every((n) => Number.isSafeInteger(n) && n >= 0) ||
      cached > input ||
      input + output === 0
    )
      throw new Error('Missing final usage')
    const usd =
      ((input - cached) * inputPrice + cached * cachedPrice + output * outputPrice) / million
    result = { usd, inputTokens: input, cachedInputTokens: cached, outputTokens: output }
  }
  if (!result) throw new Error('Missing final usage')
  return result
}

export function httpCategory(status: number) {
  switch (status) {
    case 400:
    case 422:
      return 'invalid_request'
    case 401:
      return 'authentication'
    case 403:
      return 'permission_denied'
    case 404:
      return 'not_found'
    case 408:
    case 504:
      return 'timeout'
    case 429:
      return 'rate_limit_or_quota'
    default:
      return status >= 500 ? 'upstream_server' : 'upstream_http'
  }
}

// Only retry an explicit zero-usage rejection with no partial output.
function unspentRejection(stream: string) {
  const lines = stream.trim().split(/\r?\n/)
  if (lines.length === 2 && lines[0]?.trim() === 'event: response.failed') lines.shift()
  if (lines.length !== 1 || !lines[0]?.startsWith('data:')) return false
  if (!lines[0].includes('response.failed')) return false
  const event = JSON.parse(lines[0].slice(5))
  const response = event?.response
  const usage = response?.usage
  return (
    event?.type === 'response.failed' &&
    response?.status === 'failed' &&
    event.error == null &&
    event.code == null &&
    (response.error?.type == null || response.error.type === 'server_error') &&
    (usage?.output_tokens_details?.reasoning_tokens ?? 0) === 0 &&
    ['server_error', 'service_unavailable', 'model_overloaded'].includes(response.error?.code) &&
    Array.isArray(response.output) &&
    response.output.length === 0 &&
    usage?.input_tokens === 0 &&
    usage.output_tokens === 0 &&
    usage.total_tokens === 0 &&
    (usage.input_tokens_details?.cached_tokens ?? 0) === 0
  )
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
  let deferred = new Set<string>()
  const samples: UsageSample[] = []
  let spent = 0
  let served = 0
  let retries = 0
  const reported = new Set<string>()
  let busy = false
  let stopped = false
  return createServer(async (req, res) => {
    const reject = (status: number) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: { message: 'Request refused by NAU' } }))
    }
    const refuse = (reason: keyof typeof refusals, metrics?: ContextMetrics) => {
      const status = refusals[reason]
      if (!reported.has(reason)) {
        reported.add(reason)
        log({ refused: reason, httpStatus: status, ...metrics })
      }
      reject(status)
    }
    if (req.url !== '/v1/responses' || req.method !== 'POST' || req.headers['content-encoding'])
      return refuse('route_or_encoding')
    if (stopped) return reject(429)
    if (busy) return refuse('busy')
    if (served + retries >= maxRequests) return refuse('request_limit')
    if (spent >= maxUsd) return refuse('budget_limit')
    busy = true
    let sent = false
    let httpStatus: number | null = null
    let category = 'network'
    let timeout: AbortSignal | undefined
    try {
      const chunks: Buffer[] = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 1024 * 1024) return refuse('request_too_large')
        chunks.push(chunk)
      }
      const {
        body,
        metrics,
        finish,
        diagnostics,
        deferred: nextDeferred,
      } = prepareRequest(Buffer.concat(chunks).toString('utf8'), maxUsd - spent, deferred, samples)
      const estimatedInputTokens = forecastInput(metrics.requestBytes, samples)
      const availableMicroUsd = Math.floor((maxUsd - spent) * million)
      timeout = AbortSignal.timeout(180000)
      sent = true
      served++
      const signal = timeout
      const send = async () => {
        httpStatus = null
        category = 'network'
        const upstream = await request('https://api.openai.com/v1/responses', {
          method: 'POST',
          redirect: 'error',
          signal,
          headers: {
            authorization: 'Bearer ' + apiKey,
            'content-type': 'application/json',
            accept: 'text/event-stream',
          },
          body,
        })
        httpStatus = upstream.status
        category = upstream.ok ? 'empty_response' : httpCategory(httpStatus)
        if (!upstream.ok || !upstream.body) throw new Error('Upstream refused')
        category = 'stream_error'
        const parts: Buffer[] = []
        let length = 0
        for await (const chunk of upstream.body) {
          length += chunk.byteLength
          if (length > 8 * 1024 * 1024) {
            category = 'response_too_large'
            throw new Error('Response too large')
          }
          parts.push(Buffer.from(chunk))
        }
        return Buffer.concat(parts)
      }
      let stream: Buffer
      let retry: 'connection' | 'zero_usage' | undefined
      const canRetry = retries === 0 && served < maxRequests && !finish
      try {
        stream = await send()
        category = 'invalid_usage'
        if (canRetry && unspentRejection(stream.toString('utf8'))) retry = 'zero_usage'
      } catch (error) {
        const cause = (error as { cause?: { code?: string } })?.cause
        if (
          !canRetry ||
          httpStatus !== null ||
          !['EAI_AGAIN', 'ECONNREFUSED'].includes(cause?.code ?? '')
        )
          throw error
        retry = 'connection'
        stream = Buffer.alloc(0)
      }
      if (retry) {
        retries++
        await delay(500, undefined, { signal })
        stream = await send()
      }
      category = 'invalid_usage'
      const usage = codexUsage(stream.toString('utf8'))
      category = 'proxy_error'
      deferred = nextDeferred
      spent += usage.usd
      if (metrics.toolOutputBytes > 0 && !finish) {
        samples.push({
          bytes: metrics.requestBytes,
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
        })
        if (samples.length > 3) samples.shift()
      }
      log({
        model,
        request: served,
        ...usage,
        ...(retry && { retry }),
        reservedInputTokens: reservedInputTokens(metrics.requestBytes),
        estimatedInputTokens,
        availableMicroUsd,
        requestReserveMicroUsd: Math.ceil(
          inputReserve(metrics.requestBytes) + metrics.outputTokenCap * outputPrice,
        ),
        chargedMicroUsd: Math.ceil(usage.usd * million),
        remainingMicroUsd: Math.max(0, Math.floor((maxUsd - spent) * million)),
        spentUsd: spent,
        ...metrics,
        ...diagnostics,
      })
      if (finish) stopped = true
      if (spent > maxUsd) return refuse('budget_limit')
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end(stream)
    } catch (error) {
      if (sent) {
        stopped = true
        const failure = error instanceof StreamFailure ? error : undefined
        log({
          stopped: true,
          ...(retries && { retries }),
          request: served,
          httpStatus,
          category: failure?.category ?? (timeout?.aborted ? 'timeout' : category),
          ...(failure && { reason: failure.reason }),
        })
      }
      if (sent) return reject(502)
      if (error instanceof ReservationError) refuse('budget_reservation', error.metrics)
      else refuse('invalid_request')
    } finally {
      busy = false
    }
  })
}
