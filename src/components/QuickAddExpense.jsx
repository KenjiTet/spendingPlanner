import { useRef, useState } from 'react'
import { formatAmount, formatAmountIn, formatDay, parseAmount } from '../utils/format.js'
import { toDateValue } from '../utils/tracking.js'
import CategoryGroups from './CategoryGroups.jsx'
import CurrencySelect from './CurrencySelect.jsx'
import DatePicker from './DatePicker.jsx'
import Icon from './Icon.jsx'
import Sheet from './Sheet.jsx'
import Toast from './Toast.jsx'

// Longest note kept with an expense
const NOTE_MAX_LENGTH = 120

// Class carrying the sub-group colour of the budget, neutral for lines outside any sub-group
function toneClass(base, color) {
  if (!color) {
    return base
  }

  return `${base} subgroup--${color}`
}

/**
 * The amount as paid, added to the confirmation when it was typed in another currency than the reference one
 * @param {number} amount
 * @param {string} currency
 * @param {string} mainCurrency
 */
function paidNoteOf(amount, currency, mainCurrency) {
  if (currency === mainCurrency) {
    return ''
  }

  return ` (${formatAmountIn(amount, currency)})`
}

/**
 * The sub-groups narrowed to the offered lines, the selected one joining them so a corrected expense stays in sight
 * @param {{ id: string, lines: { id: string }[] }[]} groups
 * @param {Set<string>} offeredIds
 * @param {string | undefined} selected
 */
function shownGroupsOf(groups, offeredIds, selected) {
  return groups
    .map((group) => ({ ...group, lines: group.lines.filter((line) => offeredIds.has(line.id) || line.id === selected) }))
    .filter((group) => !!group.lines.length)
}

/**
 * Groups the expenses, already sorted by day, into one entry per day carrying its total
 * @param {{ amount: number, spent_on: string }[]} expenses
 */
function groupByDay(expenses) {
  return expenses.reduce((days, expense) => {
    const last = days[days.length - 1]

    if (last?.day === expense.spent_on) {
      last.items.push(expense)
      last.total += expense.amount
      return days
    }

    return [...days, { day: expense.spent_on, total: expense.amount, items: [expense] }]
  }, [])
}

/**
 * The viewer's expenses of the month in a sheet, grouped by day, latest day first, each one correctable or removable
 * @param {object} props
 * @param {{ id: string, line_id: string, amount: number, spent_on: string, note: string }[]} props.history
 * @param {Record<string, { label: string }>} props.lines - from indexLines
 * @param {(expense: object) => void} props.onEdit
 * @param {(id: string) => void} props.onRemove
 */
function ExpenseHistorySheet({ history, lines, onEdit, onRemove }) {
  const [open, setOpen] = useState(false)

  function edit(expense) {
    setOpen(false)
    onEdit(expense)
  }

  return (
    <>
      <button type="button" className="quick-add__history" onClick={() => setOpen(true)}>
        <Icon name="history" className="icon" />
        Historique
      </button>

      <Sheet
        open={open}
        title="Historique"
        description="Vos dépenses de ce mois, jour par jour, le plus récent en premier."
        tall
        onClose={() => setOpen(false)}
      >
        {!history.length && <p className="section__hint">Aucune dépense ce mois-ci.</p>}

        {!!history.length && (
          <ol className="recent__days">
            {groupByDay(history).map((group, dayIndex) => (
              <li key={`history-day-${group.day}-${dayIndex}`} className="recent__day">
                {/* Each day opens on its date and what was spent that day */}
                <header className="recent__day-header">
                  <h3 className="recent__day-title">{formatDay(group.day)}</h3>
                  <span className="recent__day-total">{formatAmount(group.total)}</span>
                </header>

                <ul className="recent__list">
                  {group.items.map((expense, index) => (
                    <li key={`history-${expense.id}-${index}`} className="recent__item">
                      <span className="recent__text">
                        <span className="recent__label">{lines[expense.line_id]?.label ?? 'Ligne supprimée'}</span>
                        {!!expense.note && <span className="recent__note">{expense.note}</span>}
                      </span>

                      <span className="recent__amount">{formatAmount(expense.amount)}</span>

                      {/* Correcting removes the entry first, so neither is offered once a repayment covers it */}
                      {!!lines[expense.line_id] && !expense.settlement_id && (
                        <button type="button" className="recent__action" onClick={() => edit(expense)}>
                          Modifier
                        </button>
                      )}

                      {!expense.settlement_id && (
                        <button
                          type="button"
                          className="recent__action recent__action--delete"
                          onClick={() => onRemove(expense.id)}
                          aria-label={`Supprimer ${lines[expense.line_id]?.label ?? ''} ${formatAmount(expense.amount)}`}
                        >
                          ×
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        )}
      </Sheet>
    </>
  )
}

/**
 * Fast entry of an expense: the filter on top, the choices scrolling in the middle, the amount and the button at the
 * bottom, under the thumb
 * @param {object} props
 * @param {object} props.plan - for the calendar of the date picker
 * @param {string} props.slotId - the place this person holds in the plan
 * @param {{ id: string, label: string }[]} props.scopes - parts of the plan to filter the categories on, none on a solo plan
 * @param {string} props.scope - the part shown
 * @param {(scope: string) => void} props.onScopeChange
 * @param {{ id: string, label: string, color?: string, lines: object[] }[]} props.groups - every line of the viewer, most used first
 * @param {Set<string>} props.offeredIds - lines shown as categories: typed by hand and in the part of the plan filtered on
 * @param {Record<string, { label: string, color?: string }>} props.lines - from indexLines
 * @param {{ id: string, line_id: string, label: string, amount: number }[]} props.presets - one-tap expenses
 * @param {() => void} props.onManagePresets
 * @param {string} props.mainCurrency - every amount is booked in it
 * @param {string[]} props.currencies - those an amount may be typed in, the likeliest first
 * @param {number} props.likelyCurrencyCount - how many of them lead the list
 * @param {(amount: number, currency: string) => number | undefined} props.toMainCurrency - undefined without a known rate
 * @param {(input: { id?: string, lineId: string, amount: number, spentOn: string, note: string }) => Promise<string | undefined>} props.onAdd
 * @param {object[]} props.history - the viewer's expenses of the month, latest entry first
 * @param {(id: string) => void} props.onRemove
 */
export default function QuickAddExpense({
  plan,
  slotId,
  scopes,
  scope,
  onScopeChange,
  groups,
  offeredIds,
  lines,
  presets,
  onManagePresets,
  mainCurrency,
  currencies,
  likelyCurrencyCount,
  toMainCurrency,
  history,
  onAdd,
  onRemove,
}) {
  const amountRef = useRef(undefined)
  const [amount, setAmount] = useState('')
  // Kept from one entry to the next, as abroad every receipt comes in the same currency
  const [currency, setCurrency] = useState(mainCurrency)
  // No category is chosen in advance: a wrong default would be booked without a second look
  const [lineId, setLineId] = useState(undefined)
  const [spentOn, setSpentOn] = useState(() => toDateValue(new Date()))
  // What the expense was, written by hand: the categories alone rarely say it
  const [note, setNote] = useState('')
  const [message, setMessage] = useState('')
  // Pill shown at the top of the screen, its id restarting the animation on each one
  const [toast, setToast] = useState(undefined)

  /**
   * Books an expense and confirms it at the top of the screen
   * @param {{ lineId: string, amount: number, note?: string }} input - the amount in the reference currency
   * @param {string} [paidNote] - the amount as paid, when typed in another currency
   */
  async function book(input, paidNote = '') {
    const id = crypto.randomUUID()
    const error = await onAdd({ ...input, id, spentOn, note: input.note ?? '' })

    setMessage(error ?? '')

    if (!error) {
      setToast({ id, tone: 'success', text: `${lines[input.lineId].label} ${formatAmount(input.amount)} a été ajouté${paidNote}` })
    }

    return error
  }

  // A shortcut books right away on the chosen date, the form itself left untouched
  function bookPreset(preset) {
    book({ lineId: preset.line_id, amount: preset.amount, note: preset.label })
  }

  // Correcting an expense takes it back into the form, to be fixed and added again
  function edit(expense) {
    onRemove(expense.id)
    // A booked amount is always in the reference currency
    setAmount(expense.amount.toFixed(2))
    setCurrency(mainCurrency)
    setLineId(expense.line_id)
    setSpentOn(expense.spent_on)
    setNote(expense.note ?? '')
    setMessage('')
    amountRef.current.focus()
  }

  // A category of another part of the plan would stay selected out of sight
  function changeScope(next) {
    setLineId(undefined)
    onScopeChange(next)
  }

  async function handleSubmit(event) {
    event.preventDefault()

    const value = parseAmount(amount)

    if (value <= 0) {
      setMessage('Saisissez un montant supérieur à zéro.')
      amountRef.current.focus()
      return
    }

    // The inline message sits below the list, out of sight: the missing category pops at the top instead
    if (!lineId) {
      setMessage('')
      setToast({ id: crypto.randomUUID(), tone: 'warning', text: 'Choisissez une catégorie.' })
      return
    }

    const converted = toMainCurrency(value, currency)

    if (converted === undefined) {
      setMessage(`Taux de change ${currency} indisponible, réessayez plus tard.`)
      return
    }

    const error = await book({ lineId, amount: converted, note: note.trim() }, paidNoteOf(value, currency, mainCurrency))

    // The form starts over, the date kept: several receipts of the same day are often typed in a row
    if (!error) {
      setAmount('')
      setLineId(undefined)
      setNote('')
    }
  }

  return (
    <form className="card quick-add" onSubmit={handleSubmit}>
      {/* The date sits on top beside the history, leaving the whole bottom row to the amount */}
      <header className="quick-add__header" data-tour="expense-date">
        <DatePicker plan={plan} slotId={slotId} value={spentOn} onChange={setSpentOn} />
        <ExpenseHistorySheet history={history} lines={lines} onEdit={edit} onRemove={onRemove} />
      </header>

      <section className="quick-add__categories" aria-label="Catégorie" data-tour="expense-category">
        {/* The filter sits beside the title, outside the scrolling part so it stays in sight */}
        <header className="quick-add__heading">
          <h3 className="quick-add__title">Catégorie</h3>

          {!!scopes.length && (
            <span className="switch switch--segmented switch--small" role="group" aria-label="Catégories affichées">
              {scopes.map((option, index) => (
                <button
                  key={`scope-${option.id}-${index}`}
                  type="button"
                  className="switch__option"
                  onClick={() => changeScope(option.id)}
                  aria-pressed={option.id === scope}
                >
                  {option.label}
                </button>
              ))}
            </span>
          )}
        </header>

        {/* Only this part scrolls, so the shortcuts, the amount and the button never leave the screen */}
        <div className="quick-add__scroll">
          <CategoryGroups groups={shownGroupsOf(groups, offeredIds, lineId)} selected={lineId} onSelect={setLineId} />
        </div>
      </section>

      {/* One tap books a shortcut; the last pill opens the sheet where they are created and removed */}
      <section className="quick-add__block" aria-label="Raccourcis" data-tour="expense-shortcuts">
        <h3 className="quick-add__title">Raccourcis</h3>

        <ul className="chips">
          {presets.map((preset, index) => (
            <li key={`preset-chip-${preset.id}-${index}`}>
              <button
                type="button"
                className={toneClass('chip', lines[preset.line_id].color)}
                onClick={() => bookPreset(preset)}
              >
                {lines[preset.line_id].label}
                <span className="chip__amount">{formatAmount(preset.amount)}</span>
              </button>
            </li>
          ))}

          <li>
            <button type="button" className="chip chip--other" onClick={onManagePresets}>
              + Ajouter
            </button>
          </li>
        </ul>
      </section>

      <footer className="quick-add__footer">
        {!!message && (
          <p className="quick-add__message" role="alert">
            {message}
          </p>
        )}

        {/* Kept with the expense and shown in the history, so a line like "Divers" still says what it was */}
        <input
          className="quick-add__note"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Note (facultatif)"
          aria-label="Note"
          maxLength={NOTE_MAX_LENGTH}
        />

        {/* Amount and button on one row at the bottom, within reach of the thumb */}
        <div className="quick-add__amount" data-tour="expense-amount">
          {/* Not a label: tapping the field would open the currency list, the first control inside it */}
          <div className="quick-add__field">
            {/* Another currency than the reference one is converted into it when the expense is added */}
            <CurrencySelect currencies={currencies} pinned={likelyCurrencyCount} value={currency} onChange={setCurrency} />
            <input
              ref={amountRef}
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="0.00"
              aria-label="Montant"
            />
          </div>

          <button type="submit" className="form__submit quick-add__submit">
            Ajouter
          </button>
        </div>
      </footer>

      {!!toast && <Toast key={toast.id} text={toast.text} tone={toast.tone} onDone={() => setToast(undefined)} />}
    </form>
  )
}
