import { formatAxisAmount, formatRoundAmount } from '../utils/format.js'

// Short sentence telling how much is left, or by how much the budget is exceeded, read out with the bar
function hintOf(spent, budget) {
  if (spent > budget) {
    return `Dépassé de ${formatRoundAmount(spent - budget)}`
  }

  return `Reste ${formatRoundAmount(budget - spent)}`
}

// A rhythm marker is only worth drawing inside the bar: a period not started or already over has nothing to tell
function isMarked(pace) {
  return pace > 0 && pace < 1
}

/**
 * Budget gauge coloured by how close the spending is to the limit, what is left being the figure to act on
 * @param {object} props
 * @param {string} props.label
 * @param {number} props.spent
 * @param {number} props.budget
 * @param {number} props.fill - 0 to 1
 * @param {'ok' | 'warning' | 'over'} props.status
 * @param {number} [props.pace] - share of the period already lived, marked on the bar; unmarked when omitted
 * @param {'line' | 'group'} [props.size]
 */
export default function Gauge({ label, spent, budget, fill, status, pace, size = 'line' }) {
  // CSS cannot read a number out of the markup, so the marker is placed on the element itself
  function placeMarker(element) {
    if (!element) {
      return
    }

    element.style.setProperty('--pace', `${pace * 100}%`)
  }

  return (
    <div className={`gauge gauge--${status} gauge--${size}`}>
      <p className="gauge__head">
        <span className="gauge__label">{label}</span>
        {/* The currency is carried by the figure below, this row only says what it is drawn from */}
        <span className="gauge__figures">
          {formatAxisAmount(spent)} / {formatAxisAmount(budget)}
        </span>
      </p>

      <p className="gauge__remaining">{formatRoundAmount(budget - spent)}</p>

      <div className="gauge__track">
        <meter className="gauge__meter" min="0" max="1" value={fill} aria-label={`${label} : ${hintOf(spent, budget)}`} />

        {/* Where an even rhythm would stand today: a bar reaching past it is spending too fast */}
        {isMarked(pace) && <span className="gauge__pace" ref={placeMarker} aria-hidden="true" />}
      </div>
    </div>
  )
}
