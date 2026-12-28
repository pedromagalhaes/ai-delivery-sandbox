import { manualQA, requireManualTicket } from './manual-qa.ts'
import { SyncFailure, syncRequest, type SyncStage } from './sync-diagnostic.ts'
import { matchesApprovalStatus, issueUrl, issueQuery, parseJiraIssue } from './jira.ts'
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
  items: { fieldId: string; from?: string; to?: string; fromString: string; toString: string }[]
}

async function readHistory(request: ReturnType<typeof jiraRequest>): Promise<Change[]> {
  const first = await request('history', '/changelog?maxResults=1')
  const total = first.total
  if (!Number.isSafeInteger(total) || total < 1)
    throw new SyncFailure('history', 'invalid_response', 'Missing history', 200)
  const offset = Math.max(0, total - 4)
  const page = await request('history', '/changelog?maxResults=4&startAt=' + offset)
  if (
    page.total !== total ||
    page.startAt !== offset ||
    !Array.isArray(page.values) ||
    page.values.length !== total - offset
  )
    throw new SyncFailure('history', 'invalid_response', 'Incomplete history', 200)
  return page.values
}

function manualRenewal(history: Change[], original: string, approver: string) {
  const { fromId, toId } = platform.workflow.approval
  const cycle = history.slice(-3)
  if (!fromId || !toId || fromId === toId || cycle.length !== 3 || cycle[0]?.id !== original)
    return false
  return cycle.every((change, index) => {
    const item = change?.items?.[0]
    return (
      typeof change?.id === 'string' &&
      /^[1-9]\d{0,19}$/.test(change.id) &&
      (index === 0 || BigInt(change.id) > BigInt(cycle[index - 1]!.id)) &&
      change.author?.accountId === approver &&
      Array.isArray(change.items) &&
      change.items.length === 1 &&
      item?.fieldId === 'status' &&
      item.from === (index === 1 ? toId : fromId) &&
      item.to === (index === 1 ? fromId : toId)
    )
  })
}

function approval(
  history: Change[],
  status: string,
  statusId: string | undefined,
  options: Options,
  evidence: Evidence,
) {
  const prior = evidence.events.slice(1).reverse()
  for (const change of history.slice().reverse()) {
    const item = change.items[0]
    if (!item || item.fieldId !== 'status') break
    if (
      platform.workflow.approval.toId
        ? typeof statusId !== 'string' ||
          typeof item.from !== 'string' ||
          !/^[1-9]\d{0,19}$/.test(item.from) ||
          item.to !== statusId
        : item.toString !== status
    )
      break
    if (
      change.author.accountId === options.approver &&
      matchesApprovalStatus('to', statusId, status) &&
      matchesApprovalStatus('from', item.from, item.fromString) &&
      typeof change.id === 'string'
    )
      return change.id
    if (change.author.accountId !== options.bot || change.items.length !== 1) break
    const index = prior.findIndex((plan) => plan.transition === status)
    if (index < 0) break
    prior.splice(0, index + 1)
    statusId = item.from
    status = item.fromString
  }
  throw new SyncFailure('approval', 'approval_mismatch', 'Unverified Jira revision')
}

function scenario(text: string, pt: boolean) {
  const input = text.split(/[.!?]\s+(?:existing tests|os testes existentes)\b/iu, 1)[0]!
  const checks: string[] = []
  const filters = /filter|filtr/i.test(input)
  const empty =
    /runs\.empty|empty (?:state|results)|no (?:runs|results|matches)|sem resultados|nenhuma execução|estado vazio/iu.test(
      input,
    )
  const english = /\b(?:english|inglês|en\.json|en-us|en-gb)\b/iu.test(input)
  const portuguese = /\b(?:portuguese|português|pt\.json|pt-pt)\b/iu.test(input)
  const localized =
    english || portuguese || /translation|traduç|language|idioma|locale/i.test(input)
  const preserve = /unchanged|as before|inalterad|sem alterar|como antes/i.test(input)

  if (localized) {
    if (english && !portuguese) checks.push(pt ? 'Seleciona inglês.' : 'Select English.')
    else if (portuguese && !english) checks.push(pt ? 'Seleciona português.' : 'Select Portuguese.')
    else checks.push(pt ? 'Repete em cada idioma.' : 'Repeat in each language.')
  }
  if (/keyboard|teclado|focus|foco/i.test(input))
    checks.push(
      pt
        ? 'Usa apenas Tab, Shift+Tab e Enter. Verifica a ordem e a visibilidade do foco.'
        : 'Use only Tab, Shift+Tab and Enter. Check focus order and visibility.',
    )
  if (/mobile|telemóvel|responsive|responsivo/i.test(input))
    checks.push(
      pt
        ? 'Repete a tarefa num ecrã estreito e num ecrã largo. Verifica cortes e sobreposições.'
        : 'Repeat on narrow and wide screens. Check clipping and overlap.',
    )
  if (empty && (filters || /runs\.empty/i.test(input)))
    checks.push(
      pt
        ? 'Combina filtros até não haver resultados. Compara a mensagem completa e a pontuação com o texto pedido.'
        : 'Combine filters until no results remain. Compare the full message and punctuation with the requested text.',
    )
  else if (filters && preserve)
    checks.push(
      pt
        ? 'Compara os controlos e a disposição com a versão anterior. Filtra a lista e limpa os filtros. Confirma que a lista inicial volta a aparecer.'
        : 'Compare the controls and layout with the previous version. Filter the list, then clear the filters. Verify the original list returns.',
    )
  else if (filters && /clear|reset|limpar?|repor/i.test(input))
    checks.push(
      pt
        ? 'Aplica filtros e limpa-os. Confirma que as seleções iniciais e todos os resultados são repostos.'
        : 'Apply filters, then clear them. Verify the default selections and all results return.',
    )
  else if (filters)
    checks.push(
      pt
        ? 'Aplica filtros com e sem resultados e confirma que só aparecem os itens correspondentes.'
        : 'Apply filters with and without matches. Verify that only matching items appear.',
    )
  else if (empty)
    checks.push(
      pt
        ? 'Reproduz o estado vazio e confirma a mensagem apresentada.'
        : 'Reproduce the empty state and check the displayed message.',
    )
  if (localized && !empty)
    checks.push(
      pt
        ? 'Compara o texto apresentado com a tradução pedida.'
        : 'Compare the displayed text with the requested translation.',
    )
  if (!checks.length)
    return pt
      ? 'Reproduz as condições indicadas e compara o resultado observado com o esperado.'
      : 'Reproduce the stated conditions and compare the observed and expected results.'
  return checks.join(' ')
}

function criterionChecks(criteria: string[], pt: boolean) {
  const groups = new Map<string, number[]>()
  criteria.forEach((text, index) => {
    const check = scenario(text, pt)
    const numbers = groups.get(check) ?? []
    numbers.push(index + 1)
    groups.set(check, numbers)
  })
  return Array.from(groups, ([check, numbers]) => {
    const single = pt ? 'Critério' : 'Criterion'
    const plural = pt ? 'Critérios' : 'Criteria'
    return (numbers.length === 1 ? single : plural) + ' ' + numbers.join(', ') + ' · ' + check
  })
}

function instructions(
  evidence: Evidence,
  criteria: string[],
  description: string,
  manual: boolean,
) {
  const count = criteria.length
  const plan = evidence.events.at(-1)!
  const qa = plan.qa
  const lang = platform.workflow.qa.language.split('-')[0]
  if (lang !== 'en' && lang !== 'pt')
    throw new SyncFailure('qa_plan', 'configuration', 'Unsupported sync language')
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
      if (count > 30) throw new SyncFailure('qa_plan', 'configuration', 'Too many criteria')
      lines.push(
        pt
          ? 'Confirma a versão no ambiente de destino. Reproduz o cenário do pedido com dados de teste.'
          : 'Confirm the version in the target environment. Reproduce the requested scenario with test data.',
      )
      if (manual) {
        lines.push(
          pt
            ? 'Critério 1 · Em Runs, pesquisa por um valor sem resultados. Confirma a mensagem nos dois idiomas.'
            : 'Criterion 1 · In Runs, search for a value with no matches. Check the message in both languages.',
          ...manualQA.edits.map((edit) => edit.locale.toUpperCase() + ' · ' + edit.after),
          pt
            ? 'Critério 2 · Limpa os filtros e confirma que a lista volta a aparecer.'
            : 'Criterion 2 · Clear filters and verify the list returns.',
        )
      } else if (count) lines.push(...criterionChecks(criteria, pt))
      else lines.push(scenario(description, pt))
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
  let base: URL
  try {
    base = issueUrl(key, cloud)
  } catch {
    throw new SyncFailure('configuration', 'configuration', 'Invalid Jira configuration')
  }
  return async function request(stage: SyncStage, path: string, body?: unknown) {
    return syncRequest(
      stage,
      () =>
        fetch(path === '/myself' ? new URL('../myself', base) : base.href + path, {
          redirect: 'error',
          signal: AbortSignal.timeout(15000),
          headers: {
            Authorization: authorization,
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
        }),
      body ? (path === '/comment' ? 201 : 204) : 200,
      'Jira sync',
    )
  }
}

export async function checkJiraAccount(options: AccountOptions, post: boolean) {
  const { key, bot, approver, authorization, confirmation } = options
  if (!bot.trim() || !approver.trim() || !authorization || bot === approver)
    throw new SyncFailure('configuration', 'configuration', 'Separate identity required')
  if (post && (platform.workflow.profile !== 'assisted' || confirmation !== key + ':test-comment'))
    throw new SyncFailure('trigger', 'not_authorised', 'Test not authorised')
  const request = jiraRequest(options)
  if ((await request('identity', '/myself')).accountId !== bot)
    throw new SyncFailure('identity', 'identity_mismatch', 'Unexpected Jira writer', 200)
  const demo = async (stage: 'issue_read' | 'issue_recheck' | 'transition_verify') => {
    const issue = await request(stage, '?fields=project,status,summary,creator,updated')
    if (
      issue.key !== key ||
      issue.fields?.project?.key !== platform.jira.project ||
      issue.fields?.summary !== 'Jira sync connection test'
    )
      throw new SyncFailure(stage, 'issue_mismatch', 'Unexpected demo issue', 200)
    if (!matchesApprovalStatus('from', issue.fields.status?.id, issue.fields.status?.name))
      throw new SyncFailure(stage, 'status_mismatch', 'Unexpected demo issue', 200)
    if (issue.fields.creator?.accountId !== approver)
      throw new SyncFailure(stage, 'creator_mismatch', 'Unexpected demo issue', 200)
    if (!Number.isFinite(Date.parse(issue.fields.updated)))
      throw new SyncFailure(stage, 'invalid_response', 'Unexpected demo issue', 200)
    return issue.fields.updated
  }
  const version = await demo('issue_read')
  const message =
    'Jira sync connection verified. This is a test comment only. No delivery was started.'
  const verified = async (stage: 'comments_read' | 'comment_verify') => {
    const page = await request(stage, '/comment?maxResults=2')
    if (page.startAt !== 0 || !Array.isArray(page.comments) || page.total !== page.comments.length)
      throw new SyncFailure(stage, 'invalid_response', 'Incomplete comments', 200)
    if (!page.total) return false
    const comment = page.comments[0]
    if (
      page.total !== 1 ||
      comment?.author?.accountId !== bot ||
      comment?.body?.content?.[0]?.content?.[0]?.text !== message
    )
      throw new SyncFailure(stage, 'comment_mismatch', 'Unexpected demo comments', 200)
    return true
  }
  if (await verified('comments_read'))
    return { accountVerified: true, commentVerified: true, posted: false }
  if (!post) return { accountVerified: true, commentVerified: false, posted: false }
  if ((await demo('issue_recheck')) !== version)
    throw new SyncFailure('issue_recheck', 'revision_changed', 'Demo changed', 200)
  await request('comment_post', '/comment', {
    body: {
      type: 'doc',
      version: 1,
      content: [{ type: 'paragraph', content: [{ type: 'text', text: message }] }],
    },
  })
  if (!(await verified('comment_verify')))
    throw new SyncFailure('comment_verify', 'comment_mismatch', 'Comment not verified', 200)
  return { accountVerified: true, commentVerified: true, posted: true }
}

export async function syncJira(options: Options) {
  const { key, authorization, approver, bot, apply, confirmation } = options
  const manual = options.run.startsWith('manual-qa/')
  const run = manual ? options.run.slice('manual-qa/'.length) : options.run
  if (!bot.trim() || !approver.trim() || bot === approver || !authorization)
    throw new SyncFailure('configuration', 'configuration', 'Separate identity required')
  const evidence = await observeDelivery(run, manual)
  const plan = evidence.events.at(-1)!
  const handoff = platform.workflow.profile === 'qa-handoff' && plan.event === 'deployed'
  const readyId = plan.qa?.readyStatusId
  if (
    handoff &&
    (!readyId ||
      !plan.transition ||
      !plan.comment ||
      !plan.qa?.generateTestPlan ||
      !plan.qa.includeEvidence ||
      !evidence.branchChange)
  )
    throw new SyncFailure('qa_plan', 'configuration', 'Incomplete QA handoff')
  if (
    manual &&
    (plan.event !== 'deployed' ||
      !plan.qa ||
      !plan.comment ||
      (!handoff && (plan.transition !== null || platform.workflow.profile !== 'assisted')))
  )
    throw new SyncFailure(
      'evidence',
      'evidence_mismatch',
      'Manual QA requires a verified deployment',
    )
  if (evidence.ticket !== key || (plan.event === 'pr_created' && !evidence.open))
    throw new SyncFailure('evidence', 'evidence_mismatch', 'Delivery mismatch')
  const expected = key + ':' + plan.id + (handoff ? ':qa-' + readyId : '')
  if (apply && (platform.workflow.profile === 'advisory' || confirmation !== expected))
    throw new SyncFailure('trigger', 'not_authorised', 'Sync not authorised')
  const request = jiraRequest(options)
  const readTicket = async (stage: 'issue_read' | 'issue_recheck' | 'transition_verify') => {
    const issue = await request(stage, '?' + issueQuery())
    try {
      return parseJiraIssue(issue, key, false)
    } catch {
      throw new SyncFailure(stage, 'invalid_response', 'Invalid Jira issue', 200)
    }
  }
  const ticket = await readTicket('issue_read')
  if (manual) {
    try {
      requireManualTicket(ticket)
    } catch {
      throw new SyncFailure('issue_read', 'issue_mismatch', 'Manual QA scope mismatch', 200)
    }
  }
  if (ticket.targetRepository !== evidence.target)
    throw new SyncFailure('issue_read', 'issue_mismatch', 'Target mismatch', 200)
  const history = await readHistory(request)
  const ready = handoff && ticket.statusId === readyId
  const last = history.at(-1)
  if (
    handoff &&
    (ready
      ? ticket.status !== plan.transition ||
        last?.author.accountId !== bot ||
        last.items.length !== 1 ||
        last.items[0]?.fieldId !== 'status' ||
        last.items[0].from !== platform.workflow.approval.toId ||
        last.items[0].to !== readyId
      : ticket.statusId !== platform.workflow.approval.toId)
  )
    throw new SyncFailure('approval', 'status_mismatch', 'Unexpected handoff status')
  const revisions = ready ? history.slice(0, -1) : history
  if (
    handoff &&
    (revisions.at(-1)?.items.length !== 1 || revisions.at(-1)?.author.accountId !== approver)
  )
    throw new SyncFailure('approval', 'approval_mismatch', 'Invalid original status change')
  let change = approval(
    revisions,
    ticket.status,
    ready ? platform.workflow.approval.toId : ticket.statusId,
    options,
    evidence,
  )
  if (evidence.branchChange !== null && change !== evidence.branchChange) {
    if (!manual || !manualRenewal(revisions, evidence.branchChange, approver))
      throw new SyncFailure('approval', 'approval_mismatch', 'Approval mismatch')
    change = evidence.branchChange
  }
  await verifyClaim(run, key, change)
  const lines = instructions(evidence, ticket.acceptanceCriteria, ticket.description, manual)
  const result = {
    event: plan.id,
    transition: plan.transition,
    comment: plan.comment,
    lines,
    ...(handoff ? { confirmation: expected } : {}),
  }
  if ((!apply && !handoff) || (!plan.transition && !plan.comment))
    return { ...result, applied: false }
  if ((await request('identity', '/myself')).accountId !== bot)
    throw new SyncFailure('identity', 'identity_mismatch', 'Unexpected Jira writer', 200)
  if (
    plan.transition &&
    plan.event !== 'deployed' &&
    plan.transition === platform.workflow.transitions.deployed
  )
    throw new SyncFailure('evidence', 'evidence_mismatch', 'Pending deployment')
  const body: { transition?: { id: string }; update?: unknown } = {}
  const resolveTransition = async () => {
    const { transitions } = await request('transitions_read', '/transitions')
    if (!Array.isArray(transitions) || transitions.some((t) => typeof t?.to?.name !== 'string'))
      throw new SyncFailure('transitions_read', 'invalid_response', 'Invalid transitions', 200)
    const matches = transitions.filter(
      (t: { to: { name: string } }) => t.to.name === plan.transition,
    )
    const match = matches[0]
    if (
      matches.length !== 1 ||
      typeof match.id !== 'string' ||
      !/^\d+$/.test(match.id) ||
      (platform.workflow.approval.toId !== undefined &&
        (typeof match.to.id !== 'string' ||
          !/^[1-9]\d{0,19}$/.test(match.to.id) ||
          match.to.id === platform.workflow.approval.toId)) ||
      (handoff &&
        (transitions.length !== 1 ||
          match.to.id !== readyId ||
          match.isAvailable !== true ||
          match.to.statusCategory?.key !== 'indeterminate' ||
          match.hasScreen !== false)) ||
      match.isGlobal !== false ||
      match.isAvailable === false ||
      !['new', 'indeterminate'].includes(match.to.statusCategory?.key)
    )
      throw new SyncFailure(
        'transitions_read',
        'unsafe_transition',
        'Unsafe or ambiguous transition',
        200,
      )
    return { id: match.id as string }
  }
  if (plan.transition && (handoff ? !ready : plan.transition !== ticket.status))
    body.transition = await resolveTransition()
  const comment = {
    body: {
      type: 'doc',
      version: 1,
      content: lines.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
    },
  }
  let existing = false
  if (plan.comment) {
    const list = await request('comments_read', '/comment?maxResults=100')
    if (
      !Array.isArray(list.comments) ||
      list.startAt !== 0 ||
      list.total !== list.comments.length ||
      list.comments.some(
        (c: { author?: { accountId?: string }; body?: { content?: unknown[] } }) =>
          !c?.author?.accountId || !Array.isArray(c.body?.content),
      )
    )
      throw new SyncFailure('comments_read', 'invalid_response', 'Incomplete comments', 200)
    existing = list.comments.some(
      (c: { author: { accountId: string }; body: typeof comment.body }) =>
        c.author.accountId === bot && c.body.content[0]?.content?.[0]?.text === lines[0],
    )
    if (existing && !handoff) return { ...result, applied: false }
    body.update = { comment: [{ add: comment }] }
  }
  if (!body.transition && !plan.comment) return { ...result, applied: false }
  if (
    JSON.stringify(await observeDelivery(run, manual)) !== JSON.stringify(evidence) ||
    JSON.stringify(await readTicket('issue_recheck')) !== JSON.stringify(ticket)
  )
    throw new SyncFailure('issue_recheck', 'revision_changed', 'Delivery changed')
  const verifyComment = async () => {
    const page = await request('comment_verify', '/comment?maxResults=100')
    if (page.startAt !== 0 || !Array.isArray(page.comments) || page.total !== page.comments.length)
      throw new SyncFailure('comment_verify', 'invalid_response', 'Incomplete comments', 200)
    const posted = page.comments.filter(
      (c: { author?: { accountId?: string }; body?: typeof comment.body }) =>
        c?.author?.accountId === bot && c.body?.content?.[0]?.content?.[0]?.text === lines[0],
    )
    const content = posted[0]?.body?.content
    if (
      posted.length !== 1 ||
      !Array.isArray(content) ||
      content.length !== lines.length ||
      !lines.every(
        (line, i) =>
          content[i]?.type === 'paragraph' &&
          content[i]?.content?.length === 1 &&
          content[i].content[0].type === 'text' &&
          content[i].content[0].text === line,
      )
    )
      throw new SyncFailure('comment_verify', 'comment_mismatch', 'QA comment not verified', 200)
  }
  if (handoff) {
    if ((existing && !apply) || ready) await verifyComment()
    if (ready || !apply) return { ...result, applied: false }
    if (!existing) {
      await request('comment_post', '/comment', comment)
    }
    const transition = await resolveTransition()
    if (transition.id !== body.transition?.id)
      throw new SyncFailure('transitions_read', 'unsafe_transition', 'Transition changed')
    if (
      JSON.stringify(await observeDelivery(run, manual)) !== JSON.stringify(evidence) ||
      JSON.stringify(await readHistory(request)) !== JSON.stringify(history)
    )
      throw new SyncFailure('issue_recheck', 'revision_changed', 'Delivery changed')
    await verifyComment()
    const current = await readTicket('issue_recheck')
    if (
      JSON.stringify(current) !==
      JSON.stringify({ ...ticket, updated: existing ? ticket.updated : current.updated })
    )
      throw new SyncFailure('issue_recheck', 'revision_changed', 'Ticket changed')
    await request('transition_post', '/transitions', { transition })
    const after = await readTicket('transition_verify')
    if (after.statusId !== readyId || after.status !== plan.transition)
      throw new SyncFailure(
        'transition_verify',
        'status_mismatch',
        'QA transition not verified',
        200,
      )
  } else if (body.transition) await request('transition_post', '/transitions', body)
  else {
    await request('comment_post', '/comment', comment)
    if (manual) await verifyComment()
  }
  return { ...result, applied: true }
}
