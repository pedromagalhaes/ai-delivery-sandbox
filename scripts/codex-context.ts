import { createHash } from 'node:crypto'

type Item = Record<string, unknown>

function repeating(history: string[]) {
  return [1, 2, 3].some((width) => {
    const length = Math.max(4, width * 3)
    const tail = history.slice(-length)
    return tail.length === length && tail.every((value, index) => value === tail[index % width])
  })
}

export function compactHistory(input: Item[]) {
  const seen = new Map<string, number>()
  const history: string[] = []
  const duplicates = new Set<number>()
  const completed: number[] = []
  for (const [index, item] of input.entries()) {
    if (item.type === 'reasoning' || item.type === 'function_call') continue
    const call = input[index - 1]
    if (
      item.type !== 'function_call_output' ||
      call?.type !== 'function_call' ||
      typeof call.call_id !== 'string' ||
      !call.call_id ||
      call.call_id !== item.call_id
    ) {
      seen.clear()
      history.length = 0
      continue
    }
    completed.push(index)
    if (
      !['read', 'list', 'check'].includes(String(call.name)) ||
      typeof call.arguments !== 'string'
    ) {
      seen.clear()
      history.length = 0
      continue
    }
    const key = JSON.stringify([call.name, call.arguments, item.output])
    history.push(key)
    if (call.name === 'check') {
      seen.clear()
      continue
    }
    const earlier = seen.get(key)
    if (earlier !== undefined) duplicates.add(earlier)
    seen.set(key, index)
  }
  const obsolete = new Set(completed.slice(0, -2).map((index) => index - 2))
  const items = input.flatMap((item, index) => {
    if (item.type === 'reasoning' && obsolete.has(index)) return []
    if (duplicates.has(index)) {
      const output = '[Identical result retained at the later call]'
      if (JSON.stringify(item.output).length > output.length + 2) return [{ ...item, output }]
    }
    return [item]
  })
  return {
    items,
    calls: completed.length,
    duplicates: duplicates.size,
    stalled: repeating(history),
  }
}

function sourceRead(call: Item) {
  if (call.name !== 'read' || typeof call.arguments !== 'string') return false
  try {
    const { path, startLine = '1', endLine = '120' } = JSON.parse(call.arguments)
    return (
      typeof path === 'string' &&
      /^(src|e2e)\/(?:[\w-]+\/)*[\w-][\w.-]*\.(?:vue|tsx?|jsx?|css)$/.test(path) &&
      [startLine, endLine].every(
        (value) => typeof value === 'string' && /^[1-9]\d{0,5}$/.test(value),
      ) &&
      Number(endLine) >= Number(startLine) &&
      Number(endLine) - Number(startLine) < 120
    )
  } catch {
    return false
  }
}

export function deferOldReads(items: Item[], targetBytes: number, previous?: ReadonlySet<string>) {
  if (!targetBytes && !previous?.size) return { input: items, keys: new Set<string>() }
  const reads: number[] = []
  for (const [index, item] of items.entries()) {
    const call = items[index - 1]
    if (
      item.type === 'function_call_output' &&
      call?.type === 'function_call' &&
      typeof call.call_id === 'string' &&
      call.call_id &&
      call.call_id === item.call_id &&
      sourceRead(call)
    )
      reads.push(index)
  }
  const input = items.slice()
  let saved = 0
  const keys = new Set<string>()
  for (const index of reads.slice(0, -2)) {
    if (!previous && saved >= targetBytes) break
    const item = items[index]!
    const output = '[Earlier source omitted for budget. Read the range again if needed.]'
    const bytes = Buffer.byteLength(JSON.stringify(item.output))
    if (bytes < 512) continue
    const key = createHash('sha256')
      .update(JSON.stringify([items[index - 1], item]))
      .digest('hex')
    if (saved >= targetBytes && !previous?.has(key)) continue
    keys.add(key)
    input[index] = { ...item, output }
    saved += bytes - Buffer.byteLength(JSON.stringify(output))
  }
  return { input, keys }
}

// Only the older opaque item in two adjacent completed read-only exchanges is optional.
export function trimReadReasoning(items: Item[]) {
  const latest = items.at(-2)
  const output = items.at(-1)?.output
  if (
    !latest ||
    !sourceRead(latest) ||
    output === undefined ||
    Buffer.byteLength(JSON.stringify(output)) < 512
  )
    return items
  for (const offset of [-6, -3]) {
    const reasoning = items.at(offset)
    const call = items.at(offset + 1)
    const result = items.at(offset + 2)
    if (
      reasoning?.type !== 'reasoning' ||
      call?.type !== 'function_call' ||
      (call.name !== 'list' && !sourceRead(call)) ||
      typeof call.call_id !== 'string' ||
      !call.call_id ||
      result?.type !== 'function_call_output' ||
      result.call_id !== call.call_id
    )
      return items
  }
  return items.toSpliced(-6, 1)
}
