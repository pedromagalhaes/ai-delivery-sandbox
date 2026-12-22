import { expect, it, vi } from 'vitest'
import type { AddressInfo } from 'node:net'
import { codexCost, codexRequest, createCodexProxy } from '../codex-proxy.ts'

const body = {
  model: 'gpt-5.3-codex',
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
    'write',
    'check',
  ])
  expect(data.max_output_tokens).toBe(8192)
  expect(() => codexRequest(JSON.stringify(body), 0.0001)).toThrow('Budget exhausted')
  for (const extra of [
    { model: 'other' },
    { stream: false },
    { previous_response_id: 'ref' },
    { tools: [] },
    { input: [{ type: 'item_reference' }] },
    { input: [{ type: 'message', content: [{ type: 'input_image' }] }] },
  ]) {
    expect(() => codexRequest(JSON.stringify({ ...body, ...extra }), 1)).toThrow('Invalid Codex')
  }
})

it('accounts for cached input and refuses incomplete usage', () => {
  expect(codexCost(event)).toBeCloseTo((900 * 1.75 + 100 * 0.175 + 100 * 14) / 1e6, 9)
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
  const request = vi.fn<typeof fetch>(async () => {
    if (httpStatus === null) throw new Error('private network details')
    return new Response(httpStatus === 204 ? null : 'private response', {
      status: httpStatus,
      statusText: 'private status',
      headers: { 'x-detail': 'private header' },
    })
  })
  const log = vi.fn<(event: Record<string, unknown>) => void>()
  const proxy = createCodexProxy({ apiKey: 'fixture', maxUsd: 1, maxRequests: 4, request, log })
  await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve))
  try {
    const url = 'http://127.0.0.1:' + (proxy.address() as AddressInfo).port + '/v1/responses'
    const post = () => fetch(url, { method: 'POST', body: JSON.stringify(body) })
    const response = await post()
    expect(response.status).toBe(502)
    expect(await response.json()).toEqual({ error: { message: 'Request refused by NAU' } })
    expect((await post()).status).toBe(429)
    expect(request).toHaveBeenCalledTimes(1)
    expect(log.mock.calls).toEqual([[{ stopped: true, request: 1, httpStatus, category }]])
  } finally {
    proxy.close()
  }
})
