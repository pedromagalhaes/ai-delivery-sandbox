import { issueUrl, readJiraIssue } from './jira.ts'
import { observeDelivery, verifyClaim } from './observe-delivery.ts'
import { platform } from './platform.ts'
import { targetPlan } from './targets.ts'

type Evidence = Awaited<ReturnType<typeof observeDelivery>>
type Options = {
  run: string
  key: string
  cloud: string
  authorization: string
  approver: string
  bot: string
  apply: boolean
  confirmation: string
}
type Change = {
  id: string
  author: { accountId: string }
  items: { fieldId: string; fromString: string; toString: string }[]
}

function approval(history: Change[], status: string, options: Options, evidence: Evidence) {
  const prior = evidence.events.slice(1).reverse()
  for (const change of history.slice().reverse()) {
    const item = change.items[0]
    if (!item || item.fieldId !== 'status' || item.toString !== status) break
    if (
      change.author.accountId === options.approver &&
      status === platform.jira.triggerStatus &&
      item.fromString === platform.jira.fromStatus &&
      typeof change.id === 'string'
    )
      return change.id
    if (change.author.accountId !== options.bot || change.items.length !== 1) break
    const index = prior.findIndex((plan) => plan.transition === status)
    if (index < 0) break
    prior.splice(0, index + 1)
    status = item.fromString
  }
  throw new Error('Unverified Jira revision')
}

function scenario(input: string, pt: boolean) {
  if (/filter|filtr/i.test(input))
    return pt
      ? 'Aplica filtros com e sem resultados e depois limpa-os.'
      : 'Apply filters with and without matches, then clear them.'
  if (/keyboard|teclado|focus|foco/i.test(input))
    return pt
      ? 'Usa apenas Tab, Shift+Tab e Enter. Verifica a ordem e a visibilidade do foco.'
      : 'Use only Tab, Shift+Tab and Enter. Check focus order and visibility.'
  if (/mobile|telemóvel|responsive|responsivo/i.test(input))
    return pt
      ? 'Repete a tarefa num ecrã estreito e num ecrã largo. Verifica cortes e sobreposições.'
      : 'Repeat on narrow and wide screens. Check clipping and overlap.'
  if (/translation|traduç|language|idioma|locale/i.test(input))
    return pt
      ? 'Alterna entre idiomas e confirma o texto em cada um.'
      : 'Switch languages and check the wording in each locale.'
  return pt
    ? 'Reproduz as condições indicadas no pedido.'
    : 'Reproduce the conditions described in the request.'
}

function instructions(evidence: Evidence, criteria: string[], description: string) {
  const count = criteria.length
  const plan = evidence.events.at(-1)!
  const qa = plan.qa
  const lang = platform.workflow.qa.language.split('-')[0]
  if (lang !== 'en' && lang !== 'pt') throw new Error('Unsupported sync language')
  const pt = lang === 'pt'
  const repo = 'https://github.com/' + targetPlan(evidence.target).repository
  const lines = ['Delivery ' + plan.id]
  if (plan.event === 'blocked')
    lines.push(
      pt
        ? 'Entrega interrompida. Revê a execução antes de decidir como prosseguir.'
        : 'Delivery stopped. Review the run before deciding how to proceed.',
    )
  if (plan.event === 'pr_created')
    lines.push(pt ? 'PR aberto para revisão humana.' : 'PR opened for human review.')
  if (plan.event === 'merged')
    lines.push(
      pt ? 'PR integrado. Publicação por confirmar.' : 'PR merged. Deployment not yet confirmed.',
    )
  if (qa) {
    lines.push(
      pt
        ? 'QA · Publicação confirmada. Testes manuais pendentes.'
        : 'QA · Deployment verified. Manual testing pending.',
    )
    if (qa.generateTestPlan) {
      if (count > 30) throw new Error('Too many criteria')
      lines.push(
        pt
          ? 'Confirma a versão no ambiente de destino. Reproduz o cenário do pedido com dados de teste.'
          : 'Confirm the version in the target environment. Reproduce the requested scenario with test data.',
      )
      criteria.forEach((text, index) => {
        const label = pt ? 'Critério' : 'Criterion'
        lines.push(label + ' ' + (index + 1) + ' · ' + scenario(text, pt))
      })
      if (!count) lines.push(scenario(description, pt))
      lines.push(
        pt
          ? 'Compara cada resultado com o respetivo critério ou, na sua ausência, com a descrição. Regista se passou ou falhou. Pede esclarecimento se houver dúvidas.'
          : 'Compare each result against its criterion or, if absent, the description. Record pass or fail. Ask for clarification if expectations are unclear.',
      )
      lines.push(
        pt
          ? 'Testa também um caso limite e um fluxo não alterado. Em caso de falha, regista passos, resultado observado e evidência sem dados pessoais.'
          : 'Check a boundary case and an unchanged flow. For failures, record steps, actual result and evidence without personal data.',
      )
    }
  }
  if (!qa || qa.includeEvidence) {
    if (evidence.prNumber) lines.push(repo + '/pull/' + evidence.prNumber)
    if (qa && evidence.mergeSha) lines.push(repo + '/commit/' + evidence.mergeSha)
    lines.push(
      'https://github.com/' + platform.repository + '/actions/runs/' + plan.id.split('-')[0],
    )
  }
  return lines
}

type AccountOptions = Omit<Options, 'run' | 'apply'>

function jiraRequest({ key, cloud, authorization }: AccountOptions) {
  const base = issueUrl(key, cloud)
  return async function request(path: string, body?: unknown) {
    const response = await fetch(
      path === '/myself' ? new URL('../myself', base) : base.href + path,
      {
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
        headers: {
          Authorization: authorization,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
      },
    )
    if (response.status !== (body ? (path === '/comment' ? 201 : 204) : 200))
      throw new Error('Jira sync HTTP ' + response.status)
    if (!body) return response.json()
  }
}

export async function checkJiraAccount(options: AccountOptions, post: boolean) {
  const { key, bot, approver, authorization, confirmation } = options
  if (!bot.trim() || !approver.trim() || !authorization || bot === approver)
    throw new Error('Separate identity required')
  if (post && (platform.workflow.profile !== 'assisted' || confirmation !== key + ':test-comment'))
    throw new Error('Test not authorised')
  const request = jiraRequest(options)
  if ((await request('/myself')).accountId !== bot) throw new Error('Unexpected Jira writer')
  const demo = async () => {
    const issue = await request('?fields=project,status,summary,creator,updated')
    if (
      issue.key !== key ||
      issue.fields.project.key !== platform.jira.project ||
      issue.fields.status.name !== platform.jira.fromStatus ||
      issue.fields.summary !== 'Jira sync connection test' ||
      issue.fields.creator.accountId !== approver ||
      !Number.isFinite(Date.parse(issue.fields.updated))
    )
      throw new Error('Unexpected demo issue')
    return issue.fields.updated
  }
  const version = await demo()
  const message =
    'Jira sync connection verified. This is a test comment only. No delivery was started.'
  const verified = async () => {
    const page = await request('/comment?maxResults=2')
    if (page.startAt !== 0 || !Array.isArray(page.comments) || page.total !== page.comments.length)
      throw new Error('Incomplete comments')
    if (!page.total) return false
    const comment = page.comments[0]
    if (
      page.total !== 1 ||
      comment.author.accountId !== bot ||
      comment.body.content[0]?.content[0]?.text !== message
    )
      throw new Error('Unexpected demo comments')
    return true
  }
  if (await verified()) return { accountVerified: true, commentVerified: true, posted: false }
  if (!post) return { accountVerified: true, commentVerified: false, posted: false }
  if ((await demo()) !== version) throw new Error('Demo changed')
  await request('/comment', {
    body: {
      type: 'doc',
      version: 1,
      content: [{ type: 'paragraph', content: [{ type: 'text', text: message }] }],
    },
  })
  if (!(await verified())) throw new Error('Comment not verified')
  return { accountVerified: true, commentVerified: true, posted: true }
}

export async function syncJira(options: Options) {
  const { run, key, cloud, authorization, approver, bot, apply, confirmation } = options
  if (!bot.trim() || !approver.trim() || bot === approver || !authorization)
    throw new Error('Separate identity required')
  const evidence = await observeDelivery(run)
  const plan = evidence.events.at(-1)!
  if (evidence.ticket !== key || (plan.event === 'pr_created' && !evidence.open))
    throw new Error('Delivery mismatch')
  if (apply && (platform.workflow.profile === 'advisory' || confirmation !== key + ':' + plan.id))
    throw new Error('Sync not authorised')
  const request = jiraRequest(options)
  const ticket = await readJiraIssue(key, false, cloud, authorization)
  if (ticket.targetRepository !== evidence.target) throw new Error('Target mismatch')
  const first = await request('/changelog?maxResults=1')
  const total = first.total
  if (!Number.isSafeInteger(total) || total < 1) throw new Error('Missing history')
  const offset = Math.max(0, total - 4)
  const page = await request('/changelog?maxResults=4&startAt=' + offset)
  if (
    page.total !== total ||
    page.startAt !== offset ||
    !Array.isArray(page.values) ||
    page.values.length !== total - offset
  )
    throw new Error('Incomplete history')
  const change = approval(page.values, ticket.status, options, evidence)
  if (evidence.branchChange !== null && change !== evidence.branchChange)
    throw new Error('Approval mismatch')
  await verifyClaim(run, key, change)
  const lines = instructions(evidence, ticket.acceptanceCriteria, ticket.description)
  const result = { event: plan.id, transition: plan.transition, comment: plan.comment, lines }
  if (!apply || (!plan.transition && !plan.comment)) return { ...result, applied: false }
  if ((await request('/myself')).accountId !== bot) throw new Error('Unexpected Jira writer')
  if (
    plan.transition &&
    plan.event !== 'deployed' &&
    plan.transition === platform.workflow.transitions.deployed
  )
    throw new Error('Pending deployment')
  const body: { transition?: { id: string }; update?: unknown } = {}
  if (plan.transition && plan.transition !== ticket.status) {
    const { transitions } = await request('/transitions')
    const matches = transitions.filter(
      (t: { to: { name: string } }) => t.to.name === plan.transition,
    )
    const match = matches[0]
    if (
      matches.length !== 1 ||
      typeof match.id !== 'string' ||
      !/^\d+$/.test(match.id) ||
      match.isGlobal !== false ||
      match.isAvailable === false ||
      !['new', 'indeterminate'].includes(match.to.statusCategory?.key)
    )
      throw new Error('Unsafe or ambiguous transition')
    body.transition = { id: match.id }
  }
  const comment = {
    body: {
      type: 'doc',
      version: 1,
      content: lines.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
    },
  }
  if (plan.comment) {
    const list = await request('/comment?maxResults=100')
    if (!Array.isArray(list.comments) || list.startAt !== 0 || list.total !== list.comments.length)
      throw new Error('Incomplete comments')
    if (
      list.comments.some(
        (c: { author: { accountId: string }; body: typeof comment.body }) =>
          c.author.accountId === bot && c.body.content[0]?.content[0]?.text === lines[0],
      )
    )
      return { ...result, applied: false }
    body.update = { comment: [{ add: comment }] }
  }
  if (!body.transition && !plan.comment) return { ...result, applied: false }
  if (
    JSON.stringify(await observeDelivery(run)) !== JSON.stringify(evidence) ||
    JSON.stringify(await readJiraIssue(key, false, cloud, authorization)) !== JSON.stringify(ticket)
  )
    throw new Error('Delivery changed')
  if (body.transition) await request('/transitions', body)
  else await request('/comment', comment)
  return { ...result, applied: true }
}
