import { integrations } from '@/config/env'

export type SubscribeResult = { ok: true } | { ok: false; reason: 'invalid' | 'network' }

// Mocked: the sandbox has no backend, so requests never leave the browser.
export async function subscribe(email: string): Promise<SubscribeResult> {
  void integrations.newsletterEndpoint
  await new Promise((resolve) => setTimeout(resolve, 400))
  if (email.endsWith('@fail.example')) return { ok: false, reason: 'network' }
  return { ok: true }
}
