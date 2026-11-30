import { useMemo, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import BudgetGauges from '../components/BudgetGauges.jsx'
import MonthBudget from '../components/MonthBudget.jsx'
import MonthSwitcher from '../components/MonthSwitcher.jsx'
import NoLinesNotice from '../components/NoLinesNotice.jsx'
import PeriodSwitch from '../components/PeriodSwitch.jsx'
import PullIndicator from '../components/PullIndicator.jsx'
import SpendingCalendar from '../components/SpendingCalendar.jsx'
import SpendingPace from '../components/SpendingPace.jsx'
import SpentBreakdown from '../components/SpentBreakdown.jsx'
import useExpenses from '../hooks/useExpenses.js'
import usePullToRefresh from '../hooks/usePullToRefresh.js'
import useYearExpenses from '../hooks/useYearExpenses.js'
import { loadPreference, savePreference } from '../utils/storage.js'
import { annualTrackingOf, buildTracking, dailyBudgetOf, dailySpendingOf, daysLeftIn, firstWeekdayOf, indexLines, monthRange, paceOf, shareCountOf, spendingPaceOf, spentSlicesOf, toDateValue, toMonthValue, viewerExpensesOf, viewerShareOf, weekRangeOf, weekTrackingOf, yearRange, yearToDateTrackingOf } from '../utils/tracking.js'

const PERIOD_KEY = 'dashboard-breakdown-period'

// Landing page: where the month stands against the plan, at a glance
export default function DashboardPage() {
  const { plan, slotId, settlements, reload: reloadPlan } = useOutletContext()
  const [month, setMonth] = useState(() => toMonthValue(new Date()))
  // The breakdown follows the week, the month or the year so far, the choice being remembered on the device
  const [period, setPeriod] = useState(() => loadPreference(PERIOD_KEY) ?? 'monthly')
  const isAnnual = period === 'annual'
  const { expenses, error, reload: reloadExpenses, removeExpense } = useExpenses(plan.id, slotId, month)
  // Envelopes are followed over the year whatever the period chosen for the gauges, so the year is loaded for them too
  const hasEnvelopes = !!plan.annuals.length
  const yearExpenses = useYearExpenses(plan.id, month.slice(0, 4), isAnnual || hasEnvelopes)

  // Pulling the page down fetches what the other member of the plan may have changed
  const { indicatorRef, refreshing } = usePullToRefresh(() => Promise.all([reloadPlan(), reloadExpenses(), yearExpenses.reload(), settlements.reload()]))

  const tracking = useMemo(() => buildTracking(plan, expenses, slotId), [plan, expenses, slotId])
  const yearTracking = useMemo(() => yearToDateTrackingOf(plan, yearExpenses.expenses, slotId, month), [plan, yearExpenses.expenses, slotId, month])
  const envelopes = useMemo(() => annualTrackingOf(plan, yearExpenses.expenses, slotId), [plan, yearExpenses.expenses, slotId])
  const lines = useMemo(() => indexLines(plan), [plan])
  const hasLines = [...tracking, ...envelopes].some((scope) => !!scope.subgroups.length || !!scope.items.length)

  if (!hasLines) {
    return <NoLinesNotice />
  }

  const today = new Date()
  // Every headline figure is the viewer's part, so the breakdown adds up to the spent amount
  const { spent, budget } = viewerShareOf(plan, tracking, slotId)
  const daysLeft = daysLeftIn(month, today)
  const dailyBudget = dailyBudgetOf(plan, slotId, month)
  const days = dailySpendingOf(viewerExpensesOf(plan, expenses, lines), month, today, dailyBudget)

  // The yearly gauges count the removed expense too
  async function removeAndRecount(id) {
    await removeExpense(id)
    yearExpenses.reload()
  }

  function changePeriod(next) {
    setPeriod(next)
    savePreference(PERIOD_KEY, next)
  }

  let periodTracking = tracking

  if (period === 'weekly') {
    periodTracking = weekTrackingOf(plan, expenses, slotId, month, weekRangeOf(month, today))
  }

  if (isAnnual) {
    periodTracking = yearTracking
  }

  return (
    <>
      <PullIndicator indicatorRef={indicatorRef} refreshing={refreshing} />

      <MonthSwitcher month={month} onChange={setMonth} />

      {!!error && <p className="actions__error">{error}</p>}

      {isAnnual && !!yearExpenses.error && <p className="actions__error">{yearExpenses.error}</p>}

      <MonthBudget spent={spent} budget={budget} daysLeft={daysLeft} />

      <SpentBreakdown
        slices={spentSlicesOf(plan, periodTracking, slotId)}
        shareCount={shareCountOf(plan)}
        actions={<PeriodSwitch period={period} onChange={changePeriod} label="Période du détail des dépenses" />}
      />

      <div className="dashboard__charts">
        <SpendingCalendar
          days={days}
          firstWeekday={firstWeekdayOf(month)}
          dailyBudget={dailyBudget}
          today={toDateValue(today)}
          lines={lines}
          slotId={slotId}
          onRemove={removeAndRecount}
        />

        <SpendingPace points={spendingPaceOf(days, dailyBudget)} />
      </div>

      {/* The gauges always follow the month, whatever period the breakdown above is showing */}
      <BudgetGauges title="Budget du mois" tracking={tracking} pace={paceOf(monthRange(month), today)} tour="gauges" />

      {/* A lumpy expense is followed over the year, never against the month it happens to fall in */}
      {hasEnvelopes && (
        <BudgetGauges
          title="Budget de l’année"
          tracking={envelopes}
          pace={paceOf(yearRange(month.slice(0, 4)), today)}
          tour="annual-gauges"
        />
      )}
    </>
  )
}
