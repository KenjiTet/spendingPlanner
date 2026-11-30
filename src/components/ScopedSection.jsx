import { useState } from 'react'
import { nodeAnchor, scopeAnchor, sectionAnchor } from '../utils/anchors.js'
import { formatAmount } from '../utils/format.js'
import AmountInput from './AmountInput.jsx'
import ColorPicker from './ColorPicker.jsx'
import ConfirmSheet from './ConfirmSheet.jsx'
import NameInput from './NameInput.jsx'
import Section from './Section.jsx'
import { amountForPeriod, AUTO_COLORS, createItem, createSubgroup, SHARED, toScopeTree } from '../utils/plan.js'

// Names given to a sub-group and a line the moment they are created, before they are renamed
const NEW_SUBGROUP = 'Nouveau groupe'
const NEW_LINE = 'Nouvelle ligne'

// Section a line is sent to by the move button, named after the unit its amounts are set for
const MOVE_SECTIONS = { an: 'annuel', mois: 'mensuel' }

/**
 * What moving a line does, spelled out before it is confirmed
 * @param {{ label: string, amount: number | string } | undefined} line
 * @param {string} moveUnit - unit of the section it would join
 */
function moveMessageOf(line, moveUnit) {
  if (!line) {
    return ''
  }

  if (moveUnit === 'mois') {
    const monthly = formatAmount(amountForPeriod(line.amount, 'monthly'))

    return `« ${line.label} » rejoint le budget mensuel : son montant devient ${monthly} par mois. Les dépenses déjà saisies la suivent.`
  }

  const yearly = formatAmount(amountForPeriod(line.amount, 'yearly'))

  return `« ${line.label} » rejoint le budget annuel : son montant devient ${yearly} par an. Les dépenses déjà saisies la suivent.`
}

// Picks the next colour so two sub-groups created in a row do not look alike
function nextColor(count) {
  return AUTO_COLORS[count % AUTO_COLORS.length]
}

// Class of the automatic debit toggle, lit when the line is booked on its own
function autoClassOf(autoBook) {
  if (autoBook) {
    return 'line__auto is-on'
  }

  return 'line__auto'
}

/**
 * A flat scope drops its frame; otherwise the common part, the viewer's own and the other person's each get their colour
 * @param {string} scopeId
 * @param {boolean} editable
 * @param {boolean} flat
 */
function scopeClassOf(scopeId, editable, flat) {
  if (flat) {
    return 'scope scope--flat'
  }

  if (scopeId === SHARED) {
    return 'scope scope--common'
  }

  if (editable) {
    return 'scope scope--own'
  }

  return 'scope scope--other'
}

/**
 * What the deletion of a group takes with it, empty while no deletion is asked
 * @param {{ id: string, label: string } | undefined} group
 * @param {{ parent: string }[]} items
 */
function removalMessageOf(group, items) {
  if (!group) {
    return ''
  }

  const count = items.filter((line) => line.parent === group.id).length

  if (!count) {
    return `Le groupe « ${group.label} » sera supprimé.`
  }

  if (count === 1) {
    return `Le groupe « ${group.label} » et sa ligne seront supprimés.`
  }

  return `Le groupe « ${group.label} » et ses ${count} lignes seront supprimés.`
}

// Toggles an id inside the set of blocks flipped from their default state
function toggleIn(ids, id) {
  if (ids.includes(id)) {
    return ids.filter((candidate) => candidate !== id)
  }

  return [...ids, id]
}

/**
 * Budget lines arranged under fixed scopes, each holding sub-groups and loose lines
 * @param {object} props
 * @param {string} props.title
 * @param {string} props.anchor - section key used by the element ids the plan outline links to
 * @param {string} props.tone - drives the accent colour of the card
 * @param {string} props.addLabel - wording of the button adding a line
 * @param {string} [props.unit] - period the amounts are set for, shown beside every total
 * @param {boolean} [props.autoBookable] - lines may be flagged as debited automatically every period
 * @param {string} [props.autoBookTitle] - what that flag means, the period being the section's own
 * @param {'mois' | 'an'} [props.moveUnit] - unit of the section lines may be moved to
 * @param {(id: string) => void} [props.onMovePeriod] - moves one line to that section, the button shown only with it
 * @param {number} props.total
 * @param {{ id: string, label: string }[]} props.scopes - common first, then one per person
 * @param {string[]} [props.editableScopes] - scopes the viewer may change, all of them when omitted
 * @param {number} [props.shareCount] - people the common scope is split between, its per-person amounts shown above one
 * @param {boolean} [props.flat] - a single scope shown without its header, as in a solo plan
 * @param {boolean} [props.groupless] - the scope takes lines directly instead of new groups, the section being a group already
 * @param {{ id: string, label: string, color: string, scope: string }[]} props.subgroups
 * @param {{ id: string, label: string, amount: number, autoBook?: boolean, parent: string }[]} props.items
 * @param {(line: object) => void} props.onAddLine
 * @param {(id: string, field: string, value: string | boolean) => void} props.onUpdateLine
 * @param {(id: string) => void} props.onRemoveLine
 * @param {(subgroup: object, line: object) => void} props.onAddSubgroup - the group and its first line
 * @param {(id: string, field: string, value: string) => void} props.onUpdateSubgroup
 * @param {(id: string) => void} props.onRemoveSubgroup
 */
export default function ScopedSection({
  title,
  anchor,
  tone,
  addLabel,
  unit = 'mois',
  autoBookable,
  autoBookTitle = 'Prélèvement automatique : compté comme dépensé dès le 1er du mois, sans saisie',
  moveUnit,
  onMovePeriod,
  total,
  scopes,
  editableScopes,
  shareCount = 1,
  flat = false,
  groupless = false,
  subgroups,
  items,
  onAddLine,
  onUpdateLine,
  onRemoveLine,
  onAddSubgroup,
  onUpdateSubgroup,
  onRemoveSubgroup,
}) {
  const [focusId, setFocusId] = useState(undefined)
  const [armedId, setArmedId] = useState(undefined)
  const [dragId, setDragId] = useState(undefined)
  const [overId, setOverId] = useState(undefined)
  // Ids of the blocks folded or unfolded by hand, against their default state
  const [toggled, setToggled] = useState([])
  // Group waiting for the confirmation of its deletion
  const [removalId, setRemovalId] = useState(undefined)
  // Line waiting for the confirmation of its move to the other section, where its amount changes unit
  const [movingId, setMovingId] = useState(undefined)
  const tree = toScopeTree(scopes, subgroups, items)
  const removal = subgroups.find((subgroup) => subgroup.id === removalId)
  const moving = items.find((item) => item.id === movingId)

  // Adds a new line under a sub-group, ready to be typed into
  function addLine(parent) {
    const line = createItem(NEW_LINE, 0, parent)

    onAddLine(line)
    setFocusId(line.id)
  }

  // A new group comes with a new line, ready to be filled once the group is named
  function addSubgroup(scopeId) {
    const subgroup = createSubgroup(NEW_SUBGROUP, nextColor(subgroups.length), scopeId)

    onAddSubgroup(subgroup, createItem(NEW_LINE, 0, subgroup.id))
    setFocusId(subgroup.id)
  }

  function confirmRemoval() {
    onRemoveSubgroup(removal.id)
    setRemovalId(undefined)
  }

  function confirmMove() {
    onMovePeriod(moving.id)
    setMovingId(undefined)
  }

  function endDrag() {
    setArmedId(undefined)
    setDragId(undefined)
    setOverId(undefined)
  }

  function canEdit(scopeId) {
    if (!editableScopes) {
      return true
    }

    return editableScopes.includes(scopeId)
  }

  // Lines move between sub-groups by being dropped on one of them, read-only scopes accept nothing
  function dropProps(targetId, editable) {
    if (!editable) {
      return {}
    }

    return {
      onDragOver: (event) => {
        event.preventDefault()
        event.stopPropagation()
        setOverId(targetId)
      },
      onDragLeave: (event) => {
        event.stopPropagation()
        setOverId(undefined)
      },
      onDrop: (event) => {
        event.preventDefault()
        event.stopPropagation()
        onUpdateLine(event.dataTransfer.getData('text/plain'), 'parent', targetId)
        endDrag()
      },
    }
  }

  /**
   * Scopes and the viewer's own sub-groups start unfolded, the other person's sub-groups folded
   * @param {string} id
   * @param {boolean} [openByDefault]
   */
  function isOpen(id, openByDefault = true) {
    if (toggled.includes(id)) {
      return !openByDefault
    }

    return openByDefault
  }

  function fold(id) {
    setToggled((current) => toggleIn(current, id))
  }

  // Each person's part of a common amount, nothing for a personal scope or a solo plan
  function renderShare(scopeId, amount) {
    if (scopeId !== SHARED || shareCount < 2) {
      return undefined
    }

    return <small className="amount__share">{formatAmount(amount / shareCount)} / pers.</small>
  }

  // Highlights whatever the dragged line is hovering
  function blockClass(base, id) {
    if (!!dragId && overId === id) {
      return `${base} is-drop-target`
    }

    return base
  }

  // Dims the line while it is being carried
  function lineClass(id) {
    if (dragId === id) {
      return 'line is-dragging'
    }

    return 'line'
  }

  // Another person's line, shown as plain text
  function renderReadOnlyLine(item, index) {
    return (
      <li key={`line-${item.id}-${index}`} id={nodeAnchor(item.id)} className="line line--locked">
        <span className="line__name">{item.label}</span>
        {autoBookable && item.autoBook && <span className="line__meta">Prélèvement auto</span>}
        <span className="line__total">{formatAmount(item.amount)}</span>
      </li>
    )
  }

  // Picks the line renderer matching the viewer's rights on the scope
  function lineRenderer(editable) {
    if (!editable) {
      return renderReadOnlyLine
    }

    return renderLine
  }

  function renderLine(item, index) {
    return (
      <li
        key={`line-${item.id}-${index}`}
        id={nodeAnchor(item.id)}
        className={lineClass(item.id)}
        draggable={armedId === item.id}
        onDragStart={(event) => {
          event.dataTransfer.setData('text/plain', item.id)
          event.dataTransfer.effectAllowed = 'move'
          setDragId(item.id)
        }}
        onDragEnd={endDrag}
      >
        <span
          className="line__grip"
          onMouseDown={() => setArmedId(item.id)}
          onMouseUp={() => setArmedId(undefined)}
          aria-hidden="true"
        >
          ⠿
        </span>

        <NameInput
          className="line__name"
          value={item.label}
          defaultName={NEW_LINE}
          onChange={(value) => onUpdateLine(item.id, 'label', value)}
          aria-label={addLabel}
          autoFocus={item.id === focusId}
        />

        <AmountInput
          className="line__amount"
          min="0"
          step="10"
          value={item.amount}
          onChange={(event) => onUpdateLine(item.id, 'amount', event.target.value)}
          placeholder="0"
          aria-label={`Montant par ${unit}`}
        />

        {autoBookable && (
          <button
            type="button"
            className={autoClassOf(item.autoBook)}
            onClick={() => onUpdateLine(item.id, 'autoBook', !item.autoBook)}
            aria-pressed={!!item.autoBook}
            aria-label="Prélèvement automatique"
            title={autoBookTitle}
          >
            <span aria-hidden="true">↻</span>
            {/* The word goes on a phone, the symbol alone keeping the line on one row */}
            <span className="line__auto-text">Auto</span>
          </button>
        )}

        {/* The two expense sections are each other's destination: the amount follows the unit it lands in */}
        {!!onMovePeriod && (
          <button
            type="button"
            className="line__auto line__period"
            onClick={() => setMovingId(item.id)}
            aria-label={`Basculer ${item.label} dans le budget ${MOVE_SECTIONS[moveUnit]}`}
            title={`Basculer dans le budget ${MOVE_SECTIONS[moveUnit]}`}
          >
            <span aria-hidden="true">⇄</span>
            <span className="line__auto-text">/ {moveUnit}</span>
          </button>
        )}

        <button
          type="button"
          className="list__remove"
          onClick={() => onRemoveLine(item.id)}
          aria-label={`Supprimer ${item.label}`}
        >
          ×
        </button>
      </li>
    )
  }

  const totals = (
    <span className="section__total">
      {formatAmount(total)} / {unit}
    </span>
  )

  return (
    <Section title={title} id={sectionAnchor(anchor)} tone={tone} actions={totals}>
      {tree.map((scope, scopeIndex) => {
        const editable = canEdit(scope.id)

        return (
          <article
            key={`scope-${scope.id}-${scopeIndex}`}
            id={scopeAnchor(anchor, scope.id)}
            className={scopeClassOf(scope.id, editable, flat)}
          >
            {!flat && (
              <header className="scope__header">
                <button
                  type="button"
                  className="scope__toggle"
                  onClick={() => fold(scope.id)}
                  aria-expanded={isOpen(scope.id)}
                >
                  <span className="chevron" aria-hidden="true" />
                  <h3 className="scope__title">{scope.label}</h3>
                </button>

                <span className="scope__total">
                  {formatAmount(scope.total)} / {unit}
                  {renderShare(scope.id, scope.total)}
                </span>
              </header>
            )}

            {(flat || isOpen(scope.id)) && (
              <>
                {scope.subgroups.map((subgroup, index) => (
                  <article
                    key={`subgroup-${subgroup.id}-${index}`}
                    id={nodeAnchor(subgroup.id)}
                    className={blockClass(`subgroup subgroup--${subgroup.color}`, subgroup.id)}
                    {...dropProps(subgroup.id, editable)}
                  >
                    <header className="subgroup__header">
                      {editable && (
                        <ColorPicker
                          color={subgroup.color}
                          title={`Couleur du groupe ${subgroup.label}`}
                          onPick={(color) => onUpdateSubgroup(subgroup.id, 'color', color)}
                        />
                      )}

                      {!editable && <span className={`swatch swatch--${subgroup.color}`} aria-hidden="true" />}

                      <button
                        type="button"
                        className="subgroup__toggle"
                        onClick={() => fold(subgroup.id)}
                        aria-expanded={isOpen(subgroup.id, editable)}
                        aria-label={`Replier ${subgroup.label}`}
                      >
                        <span className="chevron" aria-hidden="true" />
                      </button>

                      {editable && (
                        <NameInput
                          className="subgroup__name"
                          value={subgroup.label}
                          defaultName={NEW_SUBGROUP}
                          onChange={(value) => onUpdateSubgroup(subgroup.id, 'label', value)}
                          aria-label="Nom du groupe"
                          autoFocus={subgroup.id === focusId}
                        />
                      )}

                      {!editable && <h4 className="subgroup__name">{subgroup.label}</h4>}

                      <span className="subgroup__total">
                        {formatAmount(subgroup.total)}
                        {renderShare(scope.id, subgroup.total)}
                      </span>

                      {editable && (
                        <button
                          type="button"
                          className="list__remove"
                          onClick={() => setRemovalId(subgroup.id)}
                          aria-label={`Supprimer le groupe ${subgroup.label}`}
                        >
                          ×
                        </button>
                      )}
                    </header>

                    {isOpen(subgroup.id, editable) && (
                      <>
                        <ul className="lines">{subgroup.items.map(lineRenderer(editable))}</ul>

                        {editable && (
                          <button type="button" className="add" onClick={() => addLine(subgroup.id)}>
                            + {addLabel}
                          </button>
                        )}
                      </>
                    )}
                  </article>
                ))}

                <ul className="lines">{scope.items.map(lineRenderer(editable))}</ul>

                {/* A scope takes groups, new lines going inside one of them, unless the section is groupless */}
                {editable && !groupless && (
                  <footer className="scope__actions">
                    <button type="button" className="add" onClick={() => addSubgroup(scope.id)}>
                      + Groupe
                    </button>
                  </footer>
                )}

                {editable && groupless && (
                  <footer className="scope__actions">
                    <button type="button" className="add" onClick={() => addLine(scope.id)}>
                      + {addLabel}
                    </button>
                  </footer>
                )}
              </>
            )}
          </article>
        )
      })}

      <ConfirmSheet
        open={!!removal}
        title="Supprimer le groupe"
        message={removalMessageOf(removal, items)}
        confirmLabel="Supprimer"
        onConfirm={confirmRemoval}
        onClose={() => setRemovalId(undefined)}
      />

      {!!onMovePeriod && (
        <ConfirmSheet
          open={!!moving}
          title={`Budget ${MOVE_SECTIONS[moveUnit]}`}
          message={moveMessageOf(moving, moveUnit)}
          confirmLabel="Basculer"
          onConfirm={confirmMove}
          onClose={() => setMovingId(undefined)}
        />
      )}
    </Section>
  )
}
