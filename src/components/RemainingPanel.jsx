import { useState } from 'react'
import { formatAmount } from '../utils/format.js'
import { loadPreference, savePreference } from '../utils/storage.js'

// Whether the card was slid away, remembered per device
const HIDDEN_KEY = 'remaining-hidden'

// Flags the leftover like the recap does, so an over-allocated budget shows at a glance
function toneOf(value) {
  if (value < 0) {
    return 'remaining--negative'
  }

  return 'remaining--positive'
}

// A tax paid once a year leaves the month in the clear while the year is not: the caption carries that alone
function annualToneOf(value) {
  if (value < 0) {
    return 'remaining__annual remaining__annual--negative'
  }

  return 'remaining__annual'
}

/**
 * @param {number} monthly
 * @param {boolean} hidden
 */
function classOf(monthly, hidden) {
  const classes = ['remaining', toneOf(monthly)]

  if (hidden) {
    classes.push('remaining--hidden')
  }

  return classes.join(' ')
}

/**
 * @param {boolean} hidden
 */
function handleLabelOf(hidden) {
  if (hidden) {
    return 'Afficher le budget restant'
  }

  return 'Masquer le budget restant'
}

/**
 * What the plan leaves: beside the outline on a wide screen, a card floating over the editor on a phone,
 * where its handle slides it out of the way of the lines being typed
 * @param {object} props
 * @param {number} props.monthly
 * @param {number} props.annual
 */
export default function RemainingPanel({ monthly, annual }) {
  const [hidden, setHidden] = useState(() => loadPreference(HIDDEN_KEY) === 'true')

  function toggle() {
    const next = !hidden

    setHidden(next)

    if (next) {
      savePreference(HIDDEN_KEY, 'true')
      return
    }

    savePreference(HIDDEN_KEY, undefined)
  }

  return (
    <aside className={classOf(monthly, hidden)} aria-label="Budget restant">
      {/* Phone layout only, where the card floats: slides it off to the right edge and brings it back */}
      <button
        type="button"
        className="remaining__handle"
        onClick={toggle}
        aria-expanded={!hidden}
        aria-label={handleLabelOf(hidden)}
      >
        <span className="chevron" aria-hidden="true" />
      </button>

      <div className="remaining__figures">
        <p className="remaining__main">
          <span className="remaining__label">Reste</span>
          <strong className="remaining__amount">{formatAmount(monthly)}</strong>
        </p>

        <p className={annualToneOf(annual)}>{formatAmount(annual)} par an</p>
      </div>
    </aside>
  )
}
