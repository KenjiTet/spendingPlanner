import { useOutletContext } from 'react-router-dom'
import ScopedSection from '../components/ScopedSection.jsx'
import ChartsSection from '../components/ChartsSection.jsx'
import SummarySection from '../components/SummarySection.jsx'
import TaxSection from '../components/TaxSection.jsx'
import UnnamedLinesBanner from '../components/UnnamedLinesBanner.jsx'
import PlanTree from '../components/PlanTree.jsx'
import RemainingPanel from '../components/RemainingPanel.jsx'
import SavePanel from '../components/SavePanel.jsx'
import { monthlyTaxOf, SHARED, toScopeTree } from '../utils/plan.js'

const ANNUAL_AUTO_TITLE = 'Prélèvement automatique : compté comme dépensé dès le 1er janvier, sans saisie'

/**
 * The fixed scopes, the viewer's own part right after the common one and named as theirs
 * @param {{ id: string, label: string }[]} people
 * @param {string | undefined} slotId - the viewer's place in the plan
 * @param {{ common: string, own: string, other: string }} labels - the other one is followed by the person's name
 */
function scopesOf(people, slotId, labels) {
  const own = people.filter((person) => person.id === slotId).map((person) => ({ id: person.id, label: labels.own }))
  const others = people
    .filter((person) => person.id !== slotId)
    .map((person) => ({ id: person.id, label: `${labels.other} ${person.label}` }))

  return [{ id: SHARED, label: labels.common }, ...own, ...others]
}

// Monthly tax of each person, for the charts; nothing leaves the account monthly when it is paid once a year
function taxByPersonOf(people) {
  return Object.fromEntries(people.map((person) => [person.id, monthlyTaxOf(person)]))
}

/**
 * What the yearly envelopes take out of each person's month, read from the recap so both tell the same figure
 * @param {{ id: string, monthly: { annuals: number } }[]} columns
 */
function annualsByPersonOf(columns) {
  return Object.fromEntries(columns.map((column) => [column.id, column.monthly.annuals]))
}

/**
 * Recap column of the viewer, falling back to the household one when their place is not in the plan
 * @param {{ id: string }[]} columns - from computeTotals, the household one last
 * @param {string | undefined} slotId
 */
function ownColumnOf(columns, slotId) {
  const own = columns.find((column) => column.id === slotId)

  if (!own) {
    return columns[columns.length - 1]
  }

  return own
}

/**
 * Places whose tax this person may change: their own, and any free one when they created the plan
 * @param {object} plan
 * @param {string} userId
 */
function editableIdsOf(plan, userId) {
  const canEdit = (person) => person.userId === userId || (!person.userId && plan.createdBy === userId)

  return plan.people.filter(canEdit).map((person) => person.id)
}

// A solo plan has no personal part: its lines all stay common, ready for a second person
function visibleScopesOf(scopes, isSolo) {
  if (isSolo) {
    return scopes.slice(0, 1)
  }

  return scopes
}

// With a single person their column and the household one hold the same figures
function summaryColumnsOf(columns, isSolo) {
  if (isSolo) {
    return columns.slice(-1)
  }

  return columns
}

// The budget editor: everyone sees the whole plan and edits the common part and their own
export default function PlanPage() {
  const {
    plan,
    totals,
    userId,
    slotId,
    updateTax,
    updateTaxTiming,
    addItem,
    updateItem,
    removeItem,
    addSubgroup,
    removeSubgroup,
    moveItemPeriod,
    saveStatus,
    flush,
    showSavings,
    showTaxes,
  } = useOutletContext()

  const isSolo = plan.people.length < 2
  // What is left to the viewer alone: the common lines count for their share only
  const ownRemaining = ownColumnOf(totals.columns, slotId)
  const expenseScopes = scopesOf(plan.people, slotId, { common: 'Budget commun', own: 'Mon budget', other: 'Budget de' })
  const annualScopes = scopesOf(plan.people, slotId, { common: 'Budget commun', own: 'Mon budget', other: 'Budget de' })
  const savingScopes = scopesOf(plan.people, slotId, { common: 'Épargne commune', own: 'Mon épargne', other: 'Épargne de' })
  const taxByPerson = taxByPersonOf(plan.people)
  const annualsByPerson = annualsByPersonOf(totals.columns)
  const editableScopes = [SHARED, slotId]
  const visibleExpenseScopes = visibleScopesOf(expenseScopes, isSolo)
  const visibleAnnualScopes = visibleScopesOf(annualScopes, isSolo)
  const visibleSavingScopes = visibleScopesOf(savingScopes, isSolo)

  // What the outline beside the editor lists, in the order of the page, without the sections turned off in the profile
  const outline = [
    {
      id: 'expenses',
      title: 'Budget mensuel',
      tone: 'expense',
      total: totals.monthlyExpenses,
      scopes: toScopeTree(visibleExpenseScopes, plan.subgroups, plan.categories),
      flat: isSolo,
    },
    {
      id: 'annuals',
      title: 'Budget annuel',
      tone: 'annual',
      total: totals.yearlyAnnuals,
      scopes: toScopeTree(visibleAnnualScopes, plan.annualGroups, plan.annuals),
      flat: isSolo,
    },
    {
      id: 'savings',
      title: 'Épargne et investissements',
      tone: 'savings',
      total: totals.monthlySavings,
      scopes: toScopeTree(visibleSavingScopes, plan.savingGroups, plan.savings),
      flat: isSolo,
      visible: showSavings,
    },
  ].filter((section) => section.visible ?? true)
  const extras = [
    { id: 'tax', title: 'Impôts', visible: showTaxes },
    { id: 'summary', title: 'Récapitulatif' },
  ].filter((extra) => extra.visible ?? true)

  return (
    <div className="plan-layout">
      <div className="plan-layout__side">
        <RemainingPanel monthly={ownRemaining.monthly.remaining} annual={ownRemaining.annual.remaining} />
        <PlanTree sections={outline} extras={extras} />
        <SavePanel status={saveStatus} onSave={flush} />
      </div>

      <div className="plan-layout__main">
        <UnnamedLinesBanner lines={plan.categories} />

        <ScopedSection
          title="Budget mensuel"
          anchor="expenses"
          tone="expense"
          addLabel="Ligne de budget"
          autoBookable
          moveUnit="an"
          onMovePeriod={(id) => moveItemPeriod('categories', 'annuals', id)}
          total={totals.monthlyExpenses}
          scopes={visibleExpenseScopes}
          editableScopes={editableScopes}
          shareCount={plan.people.length}
          flat={isSolo}
          subgroups={plan.subgroups}
          items={plan.categories}
          onAddLine={(line) => addItem('categories', line)}
          onUpdateLine={(id, field, value) => updateItem('categories', id, field, value)}
          onRemoveLine={(id) => removeItem('categories', id)}
          onAddSubgroup={(subgroup, line) => addSubgroup('subgroups', 'categories', subgroup, line)}
          onUpdateSubgroup={(id, field, value) => updateItem('subgroups', id, field, value)}
          onRemoveSubgroup={(id) => removeSubgroup('subgroups', 'categories', id)}
        />

        <ScopedSection
          title="Budget annuel"
          anchor="annuals"
          tone="annual"
          addLabel="Ligne de budget"
          unit="an"
          autoBookable
          autoBookTitle={ANNUAL_AUTO_TITLE}
          moveUnit="mois"
          onMovePeriod={(id) => moveItemPeriod('annuals', 'categories', id)}
          total={totals.yearlyAnnuals}
          scopes={visibleAnnualScopes}
          editableScopes={editableScopes}
          shareCount={plan.people.length}
          flat={isSolo}
          subgroups={plan.annualGroups}
          items={plan.annuals}
          onAddLine={(line) => addItem('annuals', line)}
          onUpdateLine={(id, field, value) => updateItem('annuals', id, field, value)}
          onRemoveLine={(id) => removeItem('annuals', id)}
          onAddSubgroup={(subgroup, line) => addSubgroup('annualGroups', 'annuals', subgroup, line)}
          onUpdateSubgroup={(id, field, value) => updateItem('annualGroups', id, field, value)}
          onRemoveSubgroup={(id) => removeSubgroup('annualGroups', 'annuals', id)}
        />

        {showSavings && (
          <ScopedSection
            title="Épargne et investissements"
            anchor="savings"
            tone="savings"
            addLabel="Ligne de budget"
            groupless
            total={totals.monthlySavings}
            scopes={visibleSavingScopes}
            editableScopes={editableScopes}
            shareCount={plan.people.length}
            flat={isSolo}
            subgroups={plan.savingGroups}
            items={plan.savings}
            onAddLine={(line) => addItem('savings', line)}
            onUpdateLine={(id, field, value) => updateItem('savings', id, field, value)}
            onRemoveLine={(id) => removeItem('savings', id)}
            onAddSubgroup={(subgroup, line) => addSubgroup('savingGroups', 'savings', subgroup, line)}
            onUpdateSubgroup={(id, field, value) => updateItem('savingGroups', id, field, value)}
            onRemoveSubgroup={(id) => removeSubgroup('savingGroups', 'savings', id)}
          />
        )}

        {showTaxes && (
          <TaxSection
            people={plan.people}
            editableIds={editableIdsOf(plan, userId)}
            annualTax={totals.annualTax}
            onUpdateTax={updateTax}
            onUpdateTaxTiming={updateTaxTiming}
          />
        )}

        <ChartsSection
          people={plan.people}
          scopes={expenseScopes}
          subgroups={plan.subgroups}
          categories={plan.categories}
          taxByScope={taxByPerson}
          annualsByScope={annualsByPerson}
        />

        <SummarySection columns={summaryColumnsOf(totals.columns, isSolo)} />
      </div>
    </div>
  )
}
