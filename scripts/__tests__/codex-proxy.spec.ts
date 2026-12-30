import { trimReadReasoning } from '../codex-context.ts'
import { isRefusal } from '../codex-refusals.ts'
import { expect, it, vi } from 'vitest'
import type { AddressInfo } from 'node:net'
import { codexCost, codexRequest, codexReservation, createCodexProxy } from '../codex-proxy.ts'

const body = {
  model: 'gpt-5.4-mini',
  stream: true,
  store: true,
  input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: 'demo' }] }],
  tools: [{ type: 'namespace', name: 'mcp__nau' }, { type: 'web_search' }],
}
const event =
  'data: ' +
  JSON.stringify({
    type: 'response.completed',
    response: {
      usage: {
        input_tokens: 1000,
        output_tokens: 100,
        input_tokens_details: { cached_tokens: 100 },
      },
    },
  }) +
  '\n\n'

it('reconstructs the request with only approved local functions', () => {
  const data = JSON.parse(
    codexRequest(
      JSON.stringify({ ...body, service_tier: 'priority', max_output_tokens: 99999 }),
      1,
    ),
  )
  expect(data.store).toBe(false)
  expect(data.service_tier).toBeUndefined()
  expect(data.tools).toHaveLength(1)
  expect(data.tools[0].tools.map((tool: { name: string }) => tool.name)).toEqual([
    'list',
    'read',
    'replace_text',
    'write',
    'check',
  ])
  expect(data.max_output_tokens).toBe(8192)
  expect(() => codexRequest(JSON.stringify(body), 0.0001)).toThrow('Budget exhausted')
  for (const extra of [
    { model: 'other' },
    { model: 'gpt-5.3-codex' },
    { stream: false },
    { previous_response_id: 'ref' },
    { tools: [] },
    { input: [{ type: 'item_reference' }] },
    { input: [{ type: 'message', content: [{ type: 'input_image' }] }] },
  ]) {
    expect(() => codexRequest(JSON.stringify({ ...body, ...extra }), 1)).toThrow('Invalid Codex')
  }
})

function exchange(id: number, name = 'read', output = 'private'.repeat(100), args = '{}') {
  const call_id = String(id)
  return [
    { type: 'reasoning', encrypted_content: 'opaque'.repeat(800) + id },
    { type: 'function_call', namespace: 'mcp__nau', name, arguments: args, call_id },
    { type: 'function_call_output', call_id, output },
  ]
}

function history(...calls: ReturnType<typeof exchange>[]) {
  return JSON.stringify({ ...body, input: [...body.input, ...calls.flat()] })
}

it('retains the ticket, both recent reasoning items and the last exact read', () => {
  const raw = history(exchange(1), exchange(2), exchange(3, 'list'))
  const data = JSON.parse(codexRequest(raw, 0.25))
  expect(data.input[0]).toEqual(body.input[0])
  expect(data.input[1].call_id).toBe('1')
  expect(data.input[2].output).toContain('Identical result')
  expect(data.input.slice(3)).toEqual([...exchange(2), ...exchange(3, 'list')])
  expect(data.tool_choice).toBeUndefined()
  expect(() => codexRequest(history(exchange(1, 'shell'), exchange(2), exchange(3)), 1)).toThrow(
    'Invalid Codex',
  )
})

it('keeps different results and does not deduplicate across edits or checks', () => {
  for (const name of ['write', 'replace_text', 'check']) {
    const raw = history(exchange(1), exchange(2, name), exchange(3), exchange(4, 'read', 'changed'))
    const data = JSON.parse(codexRequest(raw, 1))
    expect(
      data.input.filter((item: { type: string }) => item.type === 'function_call_output'),
    ).toEqual(
      JSON.parse(raw).input.filter(
        (item: { type: string }) => item.type === 'function_call_output',
      ),
    )
    expect(data.tool_choice).toBeUndefined()
  }
})

it('reserves working headroom and uses a tool-free final turn only when needed', () => {
  const raw = history(exchange(1))
  const request = JSON.parse(codexRequest(raw, 1))
  expect(request.max_output_tokens).toBe(8192)
  const input = (Buffer.byteLength(JSON.stringify(request)) + 4096) * 0.75
  const budget = (input * 2 + 16384 * 0.75 + (2048 + 1500) * 4.5) / 1e6
  expect(JSON.parse(codexRequest(raw, budget)).max_output_tokens).toBe(1500)
  const remaining = (input + 10000) / 1e6
  const final = JSON.parse(codexRequest(raw, remaining))
  expect(final.tool_choice).toBe('none')
  expect(codexReservation(JSON.stringify(final), final.max_output_tokens)).toBeLessThanOrEqual(
    remaining,
  )
  expect(() => codexRequest(raw, 0.001)).toThrow('Budget exhausted')
})

it('bounds repeated cycles and stops the proxy after the final response', async () => {
  const raw = history(...Array.from({ length: 6 }, (_, i) => exchange(i, i % 2 ? 'read' : 'list')))
  const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(event))
  const log = vi.fn<(event: Record<string, unknown>) => void>()
  const proxy = createCodexProxy({ apiKey: 'fixture', maxUsd: 0.25, maxRequests: 10, request, log })
  await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve))
  try {
    const post = () =>
      fetch('http://127.0.0.1:' + (proxy.address() as AddressInfo).port + '/v1/responses', {
        method: 'POST',
        body: raw,
      })
    expect((await post()).status).toBe(200)
    expect(JSON.parse(String(request.mock.calls[0]![1]!.body)).tool_choice).toBe('none')
    expect((await post()).status).toBe(429)
    expect(request).toHaveBeenCalledTimes(1)
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ finalReason: 'no_progress', repeatedReads: 4 }),
    )
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/private|opaque|fixture/)
  } finally {
    proxy.close()
  }
})

it('reserves the next request even when previous charges are below the budget', () => {
  const remaining = 1 - 0.4481463
  expect(() => codexRequest(JSON.stringify(body), remaining)).not.toThrow()
  const large = JSON.stringify({ ...body, instructions: 'x'.repeat(320000) })
  expect(() => codexRequest(large, remaining)).not.toThrow()
  expect(() => codexRequest(large, 0.2)).toThrow('Budget exhausted')
})

it('reserves uncached mini input and caps output at the remaining budget', () => {
  const raw = JSON.stringify(body)
  const request = JSON.parse(codexRequest(raw, 1))
  expect(request.max_output_tokens).toBe(8192)
  const input = (Buffer.byteLength(JSON.stringify(request)) + 4096) * 0.75
  const budget = (tokens: number) => (input + tokens * 4.5) / 1e6
  expect(JSON.parse(codexRequest(raw, budget(256.5))).max_output_tokens).toBe(256)
  expect(() => codexRequest(raw, budget(255.5))).toThrow('Budget exhausted')
})

it('distinguishes local refusals without sending data or logging payloads', async () => {
  const output = 'private tool output €'
  const sample = JSON.stringify({
    ...body,
    input: [...body.input, { type: 'function_call_output', call_id: 'local', output }],
  })
  const request = vi.fn<typeof fetch>()
  const log = vi.fn<(event: Record<string, unknown>) => void>()
  const proxy = createCodexProxy({ apiKey: 'fixture', maxUsd: 0.001, maxRequests: 4, request, log })
  await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve))
  try {
    const url = 'http://127.0.0.1:' + (proxy.address() as AddressInfo).port + '/v1/responses'
    for (const payload of ['private', 'private', sample, 'x'.repeat(1048577)]) {
      const response = await fetch(url, { method: 'POST', body: payload })
      expect(response.status).toBe(payload.length > 1048576 ? 413 : 403)
      await response.text()
    }
    expect(request).not.toHaveBeenCalled()
    const payload = JSON.parse(codexRequest(sample, 1))
    expect(payload.max_output_tokens).toBe(8192)
    const requestBytes = Buffer.byteLength(JSON.stringify(payload))
    const refusal = log.mock.calls[1]![0]
    expect(isRefusal(JSON.stringify(refusal))).toBe(true)
    for (const extra of [
      { spentUsd: 1 },
      { reservationShortfallMicroUsd: 'private' },
      { reservationShortfallMicroUsd: -1 },
      { outputTokenCap: 256 },
      { requestBytes: -1 },
      { toolOutputBytes: 'private' },
    ])
      expect(isRefusal(JSON.stringify({ ...refusal, ...extra }))).toBe(false)
    expect(log.mock.calls).toEqual([
      [{ refused: 'invalid_request', httpStatus: 403 }],
      [
        {
          refused: 'budget_reservation',
          httpStatus: 403,
          requestBytes,
          toolOutputBytes: Buffer.byteLength(JSON.stringify(output)),
          inputReserveMicroUsd: Math.ceil((requestBytes + 4096) * 0.75),
          outputTokenCap: 0,
          reservationShortfallMicroUsd: Math.ceil((requestBytes + 4096) * 0.75 + 256 * 4.5 - 1000),
        },
      ],
      [{ refused: 'request_too_large', httpStatus: 413 }],
    ])
  } finally {
    proxy.close()
  }
})

it('accounts for cached input and refuses incomplete usage', () => {
  expect(codexCost(event)).toBeCloseTo((900 * 0.75 + 100 * 0.075 + 100 * 4.5) / 1e6, 9)
  expect(codexCost('event: response.completed\n' + event + 'data: [DONE]\n')).toBe(codexCost(event))
  expect(() => codexCost(event + event)).toThrow('Missing final usage')
  expect(() => codexCost('data: [DONE]')).toThrow('Missing final usage')
  expect(() => codexCost(event.replace('"cached_tokens":100', '"cached_tokens":1001'))).toThrow(
    'Missing final usage',
  )
})

it.each([true, false])(
  'enforces route, authentication and accounting, complete stream %s',
  async (complete) => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(complete ? event : 'data: [DONE]'))
    const log = vi.fn<(event: Record<string, unknown>) => void>()
    const proxy = createCodexProxy({
      apiKey: 'fixture',
      maxUsd: 1,
      maxRequests: complete ? 1 : 4,
      request,
      log,
    })
    await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve))
    try {
      const url = 'http://127.0.0.1:' + (proxy.address() as AddressInfo).port
      const post = async (path: string) => {
        const response = await fetch(url + path, {
          method: 'POST',
          headers: { authorization: 'Bearer client', cookie: 'client' },
          body: JSON.stringify(body),
        })
        await response.text()
        return response.status
      }
      for (const path of ['/v1/messages', '/v1/responses?extra=1', '/v1/files'])
        expect(await post(path)).toBe(403)
      expect(request).not.toHaveBeenCalled()
      expect(await post('/v1/responses')).toBe(complete ? 200 : 502)
      expect(request).toHaveBeenCalledWith(
        'https://api.openai.com/v1/responses',
        expect.objectContaining({
          redirect: 'error',
          headers: {
            authorization: 'Bearer fixture',
            'content-type': 'application/json',
            accept: 'text/event-stream',
          },
        }),
      )
      expect(await post('/v1/responses')).toBe(429)
      expect(request).toHaveBeenCalledTimes(1)
      const byteCount = expect.any(Number)
      expect(log.mock.calls[1]![0]).toMatchObject(
        complete
          ? {
              request: 1,
              inputTokens: 1000,
              outputTokens: 100,
              cachedInputTokens: 100,
              reservedInputTokens:
                Buffer.byteLength(String(request.mock.calls[0]![1]!.body)) + 4096,
              requestBytes: byteCount,
              toolOutputBytes: 0,
              outputTokenCap: 8192,
            }
          : { stopped: true },
      )
      expect(JSON.stringify(log.mock.calls)).not.toMatch(/fixture|demo|client/)
    } finally {
      proxy.close()
    }
  },
)

it.each([
  [200, 'invalid_usage'],
  [400, 'invalid_request'],
  [401, 'authentication'],
  [403, 'permission_denied'],
  [404, 'not_found'],
  [408, 'timeout'],
  [429, 'rate_limit_or_quota'],
  [500, 'upstream_server'],
  [302, 'upstream_http'],
  [204, 'empty_response'],
  [null, 'network'],
] as const)('logs only safe diagnostics for upstream status %s', async (httpStatus, category) => {
  const calls = await checkFailure(httpStatus, 'private response')
  expect(calls).toEqual([[{ stopped: true, request: 1, httpStatus, category }]])
})

it.each([
  [
    'response.failed',
    { response: { error: { code: 'server_error', message: 'private' } } },
    'response_failed',
    'server_error',
  ],
  [
    'response.incomplete',
    {
      response: {
        incomplete_details: { reason: 'max_output_tokens' },
        usage: { input_tokens: 100, output_tokens: 10 },
      },
    },
    'response_incomplete',
    'max_output_tokens',
  ],
  [
    'error',
    { code: 'insufficient_quota', message: 'private' },
    'response_error',
    'insufficient_quota',
  ],
  ['error', { error: { code: 'private code', message: 'private' } }, 'response_error', 'unknown'],
  [
    'response.failed',
    { response: { error: { code: 'private code' } } },
    'response_failed',
    'unknown',
  ],
  [
    'response.incomplete',
    { response: { incomplete_details: { reason: 'private reason' } } },
    'response_incomplete',
    'unknown',
  ],
] as const)(
  'stops on %s and records only approved diagnostics',
  async (type, details, category, reason) => {
    const failure = 'data: ' + JSON.stringify({ type, ...details }) + '\r\n\r\n'
    const calls = await checkFailure(200, 'event: ' + type + '\r\n' + failure + event)
    expect(calls).toEqual([[{ stopped: true, request: 1, httpStatus: 200, category, reason }]])
    expect(() => codexCost(event + failure)).toThrow(category)
  },
)

it('recognizes an SSE error even without a JSON type', async () => {
  const calls = await checkFailure(200, 'event: error\ndata: {"message":"private"}\n\n')
  expect(calls).toEqual([
    [{ stopped: true, request: 1, httpStatus: 200, category: 'response_error', reason: 'unknown' }],
  ])
})

async function checkFailure(httpStatus: number | null, payload: string, maxRequests = 4) {
  const request = vi.fn<typeof fetch>(async () => {
    if (httpStatus === null) throw new Error('private network details')
    return new Response(httpStatus === 204 ? null : payload, {
      status: httpStatus,
      statusText: 'private status',
      headers: { 'x-detail': 'private header' },
    })
  })
  const log = vi.fn<(event: Record<string, unknown>) => void>()
  const proxy = createCodexProxy({ apiKey: 'fixture', maxUsd: 1, maxRequests, request, log })
  await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve))
  try {
    const url = 'http://127.0.0.1:' + (proxy.address() as AddressInfo).port + '/v1/responses'
    const post = () => fetch(url, { method: 'POST', body: JSON.stringify(body) })
    const response = await post()
    expect(response.status).toBe(502)
    expect(await response.json()).toEqual({ error: { message: 'Request refused by NAU' } })
    expect((await post()).status).toBe(429)
    expect(request).toHaveBeenCalledTimes(1)
    return log.mock.calls
  } finally {
    proxy.close()
  }
}

it('keeps the minimum output reservation at the observed budget boundary', () => {
  const remaining = 0.25 - 0.1075896
  const raw = { ...body, instructions: '' }
  const request = JSON.parse(codexRequest(JSON.stringify(raw), 1))
  expect(request.max_output_tokens).toBe(8192)
  raw.instructions = 'x'.repeat(184248 - Buffer.byteLength(JSON.stringify(request)))
  expect(JSON.parse(codexRequest(JSON.stringify(raw), remaining)).max_output_tokens).toBe(256)
  raw.instructions += 'x'
  expect(() => codexRequest(JSON.stringify(raw), remaining)).toThrow('Budget exhausted')
})

it('recovers a working turn under pressure while reserving the full final turn', () => {
  const calls = Array.from({ length: 8 }, (_, i) =>
    exchange(i, 'read', String(i).repeat(5000), JSON.stringify({ path: 'src/page' + i + '.vue' })),
  )
  const raw = JSON.parse(
    history(
      exchange(20, 'read', 'a'.repeat(1400), '{"path":"src/AGENTS.md"}'),
      exchange(21, 'check', 'f'.repeat(1100)),
      exchange(22, 'write', 'Written'),
      exchange(23, 'read', 'b'.repeat(1103), '{'),
      ...calls,
    ),
  )
  raw.input.find(
    (item: { type: string; call_id: string }) =>
      item.type === 'function_call_output' && item.call_id === '0',
  ).output = [{ type: 'input_text', text: '€'.repeat(1655) }]
  raw.instructions = ''
  raw.instructions = 'x'.repeat(105152 - Buffer.byteLength(codexRequest(JSON.stringify(raw), 1)))
  const original = codexRequest(JSON.stringify(raw), 1)
  expect(Buffer.byteLength(original)).toBe(105152)
  const remaining = 0.25 - 0.06919245
  const cost = (bytes: number, cap: number) =>
    ((bytes + 4096 + 105152 + 4096 + 16384) * 0.75 + (cap + 2048) * 4.5) / 1e6
  expect(cost(105152, 1024)).toBeGreaterThan(remaining)
  const serialized = codexRequest(JSON.stringify(raw), remaining)
  const working = JSON.parse(serialized)
  expect(working.tool_choice).toBeUndefined()
  expect(working.max_output_tokens).toBe(3916)
  expect(cost(Buffer.byteLength(serialized), working.max_output_tokens + 1)).toBeGreaterThan(
    remaining,
  )
  expect(cost(Buffer.byteLength(serialized), working.max_output_tokens)).toBeLessThanOrEqual(
    remaining,
  )
  const expected = JSON.parse(original)
  const marker = expect.stringContaining('Earlier source omitted')
  for (const item of expected.input) {
    if (item.type === 'function_call_output' && Number(item.call_id) < 6) item.output = marker
  }
  expect(working.input).toEqual(expected.input)
  const final = JSON.parse(codexRequest(JSON.stringify(raw), 0.11))
  expect(final.tool_choice).toBe('none')
  expect(final.input).toEqual(JSON.parse(original).input)
})

it.each([
  { bytes: 104957, available: 0.18080755, saving: 5923, gap: 8883.95 },
  { bytes: 60272, available: 0.11929805, saving: 2244, gap: 3365.95 },
])(
  'reserves the next compacted turn at $bytes bytes',
  async ({ bytes, available, saving, gap }) => {
    const marker = '[Earlier source omitted for budget. Read the range again if needed.]'
    const source = (id: number, output: string) =>
      exchange(id, 'read', output, JSON.stringify({ path: 'src/file' + id + '.ts' }))
    const raw = JSON.parse(
      history(
        source(1, 'x'.repeat(saving + marker.length)),
        source(2, 'recent'),
        source(3, 'latest'),
      ),
    )
    raw.instructions = ''
    raw.instructions = 'p'.repeat(bytes - Buffer.byteLength(codexRequest(JSON.stringify(raw), 1)))
    expect(Buffer.byteLength(codexRequest(JSON.stringify(raw), 1))).toBe(bytes)
    expect(JSON.parse(codexRequest(JSON.stringify(raw), available)).tool_choice).toBe('none')
    const request = vi.fn<typeof fetch>().mockImplementation(async () => new Response(event))
    const log = vi.fn<(event: Record<string, unknown>) => void>()
    const proxy = createCodexProxy({
      apiKey: 'fixture',
      maxUsd: available,
      maxRequests: 5,
      request,
      log,
    })
    await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve))
    try {
      const post = async (server = proxy) => {
        const response = await fetch(
          'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/v1/responses',
          { method: 'POST', body: JSON.stringify(raw) },
        )
        expect(response.status).toBe(200)
        await response.text()
        return JSON.parse(String(request.mock.calls.at(-1)![1]!.body))
      }
      const first = await post()
      expect(first.tool_choice).toBeUndefined()
      expect(first.max_output_tokens).toBe(1024)
      expect(first.input[2].output).toBe(marker)
      const compact = bytes - saving
      const required = (2 * (compact + 4096) + 16384) * 0.75 + (1024 + 2048) * 4.5
      expect(required).toBeLessThanOrEqual(available * 1e6)
      expect(required + 1.5).toBeGreaterThan(available * 1e6)
      expect(log).toHaveBeenCalledWith(
        expect.objectContaining({
          requestBytes: compact,
          nextReserveMicroUsd: Math.ceil((compact + 4096 + 16384) * 0.75 + 2048 * 4.5),
        }),
      )
      const instructions = raw.instructions
      raw.instructions = ''
      const separate = createCodexProxy({
        apiKey: 'fixture',
        maxUsd: available,
        maxRequests: 1,
        request,
        log,
      })
      await new Promise<void>((resolve) => separate.listen(0, '127.0.0.1', resolve))
      try {
        expect((await post(separate)).input[2].output).toBe(raw.input[3].output)
      } finally {
        separate.close()
      }
      raw.input.push(...exchange(4, 'check', 'failed'))
      const second = await post()
      expect(second.input[2].output).toBe(marker)
      expect(second.input.at(-1).output).toBe('failed')
      expect(log).toHaveBeenCalledWith(expect.objectContaining({ retainedReads: 1 }))
      raw.input[3].output = 'changed'.repeat(100)
      expect((await post()).input[2].output).toBe('changed'.repeat(100))
      raw.instructions = instructions
      raw.input.splice(-3)
      raw.input[3].output = 'x'.repeat(saving + marker.length)
      raw.input[2].arguments = JSON.stringify({ path: 'src/AGENTS.md' })
      raw.instructions = 'p'.repeat(
        instructions.length + bytes - Buffer.byteLength(codexRequest(JSON.stringify(raw), 1)),
      )
      const prior = Number(log.mock.calls.at(-1)![0].spentUsd)
      const last = await post()
      expect(last.tool_choice).toBe('none')
      expect(last.input[2].output).toBe(raw.input[3].output)
      expect(log).toHaveBeenCalledWith(
        expect.objectContaining({
          finalReason: 'budget',
          workingShortfallMicroUsd: Math.ceil(gap + prior * 1e6),
        }),
      )
      expect(JSON.stringify(log.mock.calls)).not.toMatch(/fixture|opaque|AGENTS|recent|xxxxx/)
    } finally {
      proxy.close()
    }
  },
)

const recentRead = () => exchange(2, 'read', 'last'.repeat(950), '{"path":"src/page.vue"}')

it('preserves checks, edits, messages and mismatched tool exchanges under pressure', () => {
  for (const name of ['check', 'write', 'replace_text']) {
    const input = [...exchange(1, name), ...recentRead()]
    expect(trimReadReasoning(input)).toBe(input)
    const reversed = [...exchange(1, 'list'), ...exchange(2, name)]
    expect(trimReadReasoning(reversed)).toBe(reversed)
  }
  const protectedRead = [...exchange(1, 'read', 'rules', '{"path":"AGENTS.md"}'), ...recentRead()]
  expect(trimReadReasoning(protectedRead)).toBe(protectedRead)
  const interrupted = [...exchange(1, 'list'), ...body.input, ...recentRead()]
  expect(trimReadReasoning(interrupted)).toBe(interrupted)
  const mismatch = [...exchange(1, 'list'), ...recentRead()]
  mismatch[2]!.call_id = 'wrong'
  expect(trimReadReasoning(mismatch)).toBe(mismatch)
})

it.each([31868, 40000])(
  'simulates a tight working turn at %i bytes before calling the provider',
  async (bytes) => {
    const raw = JSON.parse(history(exchange(1, 'list', 'first'), recentRead()))
    raw.instructions = ''
    raw.instructions = 'x'.repeat(bytes - Buffer.byteLength(codexRequest(JSON.stringify(raw), 1)))
    const original = JSON.parse(codexRequest(JSON.stringify(raw), 1))
    const request = vi.fn<typeof fetch>().mockImplementation(async () => new Response(event))
    const log = vi.fn<(event: Record<string, unknown>) => void>()
    const proxy = createCodexProxy({
      apiKey: 'fixture',
      maxUsd: 0.0767662,
      maxRequests: 2,
      request,
      log,
    })
    await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve))
    try {
      const url = 'http://127.0.0.1:' + (proxy.address() as AddressInfo).port + '/v1/responses'
      const post = async () => {
        const res = await fetch(url, { method: 'POST', body: JSON.stringify(raw) })
        await res.text()
        return res.status
      }
      expect(await post()).toBe(200)
      const sent = JSON.parse(String(request.mock.calls[0]![1]!.body))
      const recovered = bytes === 31868
      expect(sent.tool_choice).toBe(recovered ? undefined : 'none')
      expect(sent.input).toEqual(recovered ? original.input.toSpliced(1, 1) : original.input)
      const stats = log.mock.calls[0]![0]
      expect(stats).toMatchObject({
        trimmedReadReasoning: recovered,
        estimatedInputTokens: null,
        availableMicroUsd: 76766,
        finalReason: recovered ? 'none' : 'budget',
      })
      const sentBytes = Buffer.byteLength(JSON.stringify(sent))
      const headroom = recovered ? (sentBytes + 4096 + 16384) * 0.75 + 2048 * 4.5 : 0
      expect(
        (sentBytes + 4096) * 0.75 + sent.max_output_tokens * 4.5 + headroom,
      ).toBeLessThanOrEqual(76766.2)
      expect(stats.requestReserveMicroUsd).toBe(
        Math.ceil((sentBytes + 4096) * 0.75 + sent.max_output_tokens * 4.5),
      )
      expect(stats.initialWorkingGapMicroUsd).toBe(recovered ? 3292 : 15490)
      expect(stats.plannedWorkingBytes).toBe(bytes - 4845)
      expect(stats.chargedMicroUsd).toBe(Math.ceil(codexCost(event) * 1e6))
      expect(stats.remainingMicroUsd).toBe(Math.floor((0.0767662 - codexCost(event)) * 1e6))
      expect(await post()).toBe(recovered ? 200 : 429)
      expect(request).toHaveBeenCalledTimes(recovered ? 2 : 1)
      expect(log.mock.calls.at(-1)![0].estimatedInputTokens).toBe(recovered ? 1000 : null)
      expect(JSON.stringify(log.mock.calls)).not.toMatch(/fixture|opaque|first|last|xxxxx/)
    } finally {
      proxy.close()
    }
  },
)

const rejection = {
  status: 'failed',
  error: { code: 'server_error', message: 'private' },
  output: [],
  usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
}
const failedStream = (response: unknown) =>
  'data: ' + JSON.stringify({ type: 'response.failed', response }) + '\n\n'

it('reports allowlisted nested errors without retaining provider text', async () => {
  const calls = await checkFailure(
    200,
    'data: {"type":"error","code":"private","error":{"type":"invalid_encrypted_content","message":"private"}}\n\n',
  )
  expect(calls[0]?.[0]).toMatchObject({
    category: 'response_error',
    reason: 'invalid_encrypted_content',
  })
  expect(JSON.stringify(calls)).not.toContain('private')
})

it('stops without retry on partial, ambiguous or potentially billable responses', async () => {
  for (const payload of [
    failedStream({ ...rejection, usage: null }),
    failedStream({ ...rejection, usage: { ...rejection.usage, input_tokens: 1 } }),
    failedStream({ ...rejection, output: [{}] }),
    failedStream({ ...rejection, error: { code: 'rate_limit_exceeded' } }),
    'data: {"type":"response.created"}\n\n' + failedStream(rejection),
    'data: {"type":"error","message":"private"}\n\n',
    'data: {broken response.failed',
  ])
    expect(await checkFailure(200, payload)).toHaveLength(1)
  expect(await checkFailure(200, failedStream(rejection), 1)).toHaveLength(1)
})

it.each(['connection', 'zero_usage', 'exhausted'])('bounds recovery for %s', async (mode) => {
  const request = vi.fn<typeof fetch>(async () => new Response(failedStream(rejection)))
  if (mode === 'connection')
    request.mockRejectedValueOnce(new Error('private', { cause: { code: 'EAI_AGAIN' } }))
  else request.mockResolvedValueOnce(new Response(failedStream(rejection)))
  request.mockResolvedValueOnce(new Response(event))
  const log = vi.fn<(event: Record<string, unknown>) => void>()
  const proxy = createCodexProxy({
    apiKey: 'fixture',
    maxUsd: 0.25,
    maxRequests: mode === 'exhausted' ? 2 : 5,
    request,
    log,
  })
  await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve))
  try {
    const url = 'http://127.0.0.1:' + (proxy.address() as AddressInfo).port + '/v1/responses'
    const post = () => fetch(url, { method: 'POST', body: JSON.stringify(body) })
    expect(await (await post()).text()).toBe(event)
    expect(request.mock.calls[0]?.[1]?.body).toBe(request.mock.calls[1]?.[1]?.body)
    expect(request.mock.calls[0]?.[1]?.signal).toBe(request.mock.calls[1]?.[1]?.signal)
    expect(log.mock.calls[0]?.[0]).toMatchObject({
      request: 1,
      retry: mode === 'connection' ? mode : 'zero_usage',
      spentUsd: 0.0011325,
    })
    expect((await post()).status).toBe(mode === 'exhausted' ? 429 : 502)
    expect(request).toHaveBeenCalledTimes(mode === 'exhausted' ? 2 : 3)
    expect(JSON.stringify(log.mock.calls)).not.toContain('private')
  } finally {
    proxy.close()
  }
})
