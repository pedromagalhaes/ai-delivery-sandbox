import { lstatSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { JiraIssue } from './delivery-ticket.ts'
import { platform } from './platform.ts'

const edits = [
  {
    locale: 'en',
    before: 'No runs match these filters. Clear the filters to see all runs.',
    after: 'No runs match these filters. Select “Clear filters” to see all runs.',
  },
  {
    locale: 'pt',
    before:
      'Nenhuma execução corresponde a estes filtros. Limpa os filtros para ver todas as execuções.',
    after:
      'Nenhuma execução corresponde a estes filtros. Seleciona «Limpar filtros» para ver todas as execuções.',
  },
] as const

export const manualQA = {
  id: 'runs-empty-v2',
  retiredTitle: 'Explain how to restore all runs after an empty search',
  target: 'nau-web',
  title: 'Name the Clear filters button in empty run history results',
  description:
    'Update only the empty results message in Run history in English and European Portuguese.',
  criteria: [
    edits.map(({ locale, after }) => locale.toUpperCase() + ' · ' + after).join(' '),
    'Clearing the filters restores the results without changing the controls.',
  ],
  edits,
} as const

export function requireManualTicket(ticket: JiraIssue) {
  const workflow = platform.workflow
  if (
    !['assisted', 'qa-handoff'].includes(workflow.profile) ||
    !workflow.qa.enabled ||
    !workflow.qa.generateTestPlan ||
    !workflow.qa.includeEvidence ||
    !workflow.comments.deployed ||
    ticket.requestedTarget !== manualQA.target ||
    ticket.title !== manualQA.title ||
    ticket.requestType !== 'Content update' ||
    ticket.description !== manualQA.description ||
    JSON.stringify(ticket.acceptanceCriteria) !== JSON.stringify(manualQA.criteria)
  )
    throw new Error('Unexpected manual QA request')
}

export function applyManualCopy(root: string) {
  for (const path of [root, join(root, 'src'), join(root, 'src/i18n')]) {
    if (!lstatSync(path).isDirectory()) throw new Error('Unsafe manual QA directory')
  }
  const changes = manualQA.edits.map(({ locale, before, after }) => {
    const file = join(root, 'src/i18n', locale + '.json')
    const stat = lstatSync(file)
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 512000)
      throw new Error('Unsafe manual QA file')
    const original = readFileSync(file, 'utf8')
    const key = '"empty": ' + JSON.stringify(before)
    if (original.split(key).length !== 2 || JSON.parse(original).runs?.empty !== before)
      throw new Error('Unexpected manual QA baseline')
    const next = original.replace(key, '"empty": ' + JSON.stringify(after))
    if (JSON.parse(next).runs.empty !== after) throw new Error('Invalid manual QA result')
    return { file, next }
  })
  for (const { file, next } of changes) writeFileSync(file, next)
}
