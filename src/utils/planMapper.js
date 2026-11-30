import { SHARED, toAmount } from './plan.js'

// Translates between the server rows and the in-memory plan shape the components already use.
// The database stores "no owner" as SQL NULL, so null is used at this boundary only.

// Which API resource, kind and period back each list of the in-memory plan
export const LISTS = {
  categories: { resource: 'lines', kind: 'expense', period: 'monthly', groupKey: 'subgroups' },
  annuals: { resource: 'lines', kind: 'expense', period: 'yearly', groupKey: 'annualGroups' },
  savings: { resource: 'lines', kind: 'saving', period: 'monthly', groupKey: 'savingGroups' },
  subgroups: { resource: 'groups', kind: 'expense', period: 'monthly' },
  annualGroups: { resource: 'groups', kind: 'expense', period: 'yearly' },
  savingGroups: { resource: 'groups', kind: 'saving', period: 'monthly' },
}

/**
 * Rows of one section of the plan; those saved before the annual section existed carry no period and are monthly
 * @param {string} kind
 * @param {string} period
 */
function inSection(kind, period) {
  return (row) => row.kind === kind && (row.period ?? 'monthly') === period
}

/**
 * Scope id used by the components for an owner column
 * @param {string | null} ownerId
 */
function scopeOfOwner(ownerId) {
  return ownerId ?? SHARED
}

/**
 * Owner column for a scope id
 * @param {string} scope
 */
function ownerOfScope(scope) {
  if (scope === SHARED) {
    return null
  }

  return scope
}

/**
 * Builds the plan shape expected by computeTotals and the plan components
 * @param {{ plan: object, slots: object[], groups: object[], lines: object[] }} rows
 */
export function rowsToPlan({ plan, slots, groups, lines }) {
  const toGroup = (group) => ({
    id: group.id,
    label: group.label,
    color: group.color,
    scope: scopeOfOwner(group.owner_id),
  })

  const toLine = (line) => ({
    id: line.id,
    label: line.label,
    amount: Number(line.amount),
    autoBook: !!line.auto_book,
    parent: line.group_id ?? scopeOfOwner(line.owner_id),
  })

  return {
    id: plan.id,
    name: plan.name,
    createdBy: plan.created_by,
    // Kept for the plan file format; the tax timing now belongs to each person
    settings: {},
    // A person is a place in the plan: its name is derived from the account holding it, if any
    people: slots.map((slot) => ({
      id: slot.id,
      userId: slot.user_id ?? undefined,
      label: slot.display_name ?? slot.label,
      netMonthly: Number(slot.net_monthly),
      annualTax: Number(slot.annual_tax),
      taxTiming: slot.tax_timing,
    })),
    subgroups: groups.filter(inSection('expense', 'monthly')).map(toGroup),
    annualGroups: groups.filter(inSection('expense', 'yearly')).map(toGroup),
    savingGroups: groups.filter(inSection('saving', 'monthly')).map(toGroup),
    categories: lines.filter(inSection('expense', 'monthly')).map(toLine),
    // Envelopes of the whole year, their amount read per year rather than per month
    annuals: lines.filter(inSection('expense', 'yearly')).map(toLine),
    savings: lines.filter(inSection('saving', 'monthly')).map(toLine),
  }
}

/**
 * Resolves a line parent (scope or sub-group id) into its database columns
 * @param {string} parent
 * @param {{ id: string, scope: string }[]} groups
 */
function parentToColumns(parent, groups) {
  const group = groups.find((candidate) => candidate.id === parent)

  if (!!group) {
    return { group_id: group.id, owner_id: ownerOfScope(group.scope) }
  }

  return { group_id: null, owner_id: ownerOfScope(parent) }
}

/**
 * Database row of one item of the in-memory plan
 * @param {object} plan
 * @param {keyof LISTS} listKey
 * @param {object} item
 */
export function itemToRow(plan, listKey, item) {
  const { resource, kind, period, groupKey } = LISTS[listKey]
  const position = plan[listKey].findIndex((candidate) => candidate.id === item.id)
  const base = { id: item.id, plan_id: plan.id, kind, period, label: item.label, position }

  if (resource === 'groups') {
    return { ...base, color: item.color, owner_id: ownerOfScope(item.scope) }
  }

  return {
    ...base,
    amount: toAmount(item.amount),
    auto_book: !!item.autoBook,
    ...parentToColumns(item.parent, plan[groupKey]),
  }
}

/**
 * Turns a JSON plan into the import_plan payload, each JSON person being mapped to a place or to the common part
 * @param {object} source - a plan read from a JSON file, defaults already applied
 * @param {Record<string, string>} scopeByPerson - JSON person id to place id or SHARED
 */
export function toImportPayload(source, scopeByPerson) {
  const groupIds = {}
  const lineIds = {}

  // JSON ids are free text, the database needs fresh uuids
  const resolveScope = (scope) => ownerOfScope(scopeByPerson[scope] ?? SHARED)

  const toGroups = (groups, kind, period) =>
    groups.map((group, index) => {
      groupIds[group.id] = crypto.randomUUID()

      return {
        id: groupIds[group.id],
        kind,
        period,
        label: group.label,
        color: group.color,
        owner_id: resolveScope(group.scope),
        position: index,
      }
    })

  const toLines = (lines, kind, period) =>
    lines.map((line, index) => {
      lineIds[line.id] = crypto.randomUUID()

      return {
        id: lineIds[line.id],
        kind,
        period,
        label: line.label,
        amount: toAmount(line.amount),
        auto_book: !!line.autoBook,
        group_id: groupIds[line.parent] ?? null,
        owner_id: resolveScope(line.parent),
        position: index,
      }
    })

  const groups = [
    ...toGroups(source.subgroups, 'expense', 'monthly'),
    ...toGroups(source.annualGroups, 'expense', 'yearly'),
    ...toGroups(source.savingGroups, 'saving', 'monthly'),
  ]
  const lines = [
    ...toLines(source.categories, 'expense', 'monthly'),
    ...toLines(source.annuals, 'expense', 'yearly'),
    ...toLines(source.savings, 'saving', 'monthly'),
  ]

  const slots = source.people
    .filter((person) => !!scopeByPerson[person.id] && scopeByPerson[person.id] !== SHARED)
    .map((person) => ({
      slot_id: scopeByPerson[person.id],
      // Names the place while it is free, a taken one showing its member's profile name
      label: person.label,
      net_monthly: toAmount(person.netMonthly),
      annual_tax: toAmount(person.annualTax),
      // Files saved before the timing moved to each person carry a single one for the whole plan
      tax_timing: person.taxTiming ?? source.settings.taxTiming,
    }))

  // Shortcuts of a starter plan follow their line and their person; one belongs to a place, never to the common part
  const presets = (source.presets ?? [])
    .filter((preset) => !!scopeByPerson[preset.person] && scopeByPerson[preset.person] !== SHARED)
    .map((preset) => ({
      id: crypto.randomUUID(),
      slot_id: scopeByPerson[preset.person],
      line_id: lineIds[preset.line],
      label: preset.label,
      amount: toAmount(preset.amount),
    }))

  return { groups, lines, slots, presets }
}
