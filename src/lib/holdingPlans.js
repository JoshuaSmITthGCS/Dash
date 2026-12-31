// Why a holding was bought, and the day that reason runs out. The plan is stored on the position
// itself ({ id, label, months, sessions, since, due }), so selling or removing the lot ends it.
import { shortDay, todayInNewYork } from './monthlyPicks.js'

const iso = (date) => date.toISOString().slice(0, 10)
const utc = (day) => new Date(`${day}T12:00:00Z`)
const at = (year, month, day) => new Date(Date.UTC(year, month, day, 12))
const nthWeekday = (year, month, weekday, nth) => at(year, month, 1 + (weekday - at(year, month, 1).getUTCDay() + 7) % 7 + (nth - 1) * 7)

function goodFriday(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  return at(year, Math.floor((h + l - 7 * m + 114) / 31) - 1, (h + l - 7 * m + 114) % 31 + 1 - 2)
}

const holidays = new Map()
/** The regular New York Stock Exchange holidays of a year. One-off closures are not known here. */
export function marketHolidays(year) {
  if (!holidays.has(year)) {
    const observed = (month, day) => {
      const date = at(year, month, day)
      const shift = { 0: 1, 6: -1 }[date.getUTCDay()] ?? 0
      return month === 0 && shift < 0 ? null : at(year, month, day + shift) // a Saturday New Year is not moved
    }
    const lastMonday = at(year, 4, 31 - (at(year, 4, 31).getUTCDay() + 6) % 7)
    holidays.set(year, new Set([observed(0, 1), nthWeekday(year, 0, 1, 3), nthWeekday(year, 1, 1, 3), goodFriday(year),
      lastMonday, observed(5, 19), observed(6, 4), nthWeekday(year, 8, 1, 1), nthWeekday(year, 10, 4, 4), observed(11, 25)]
      .filter(Boolean).map(iso)))
  }
  return holidays.get(year)
}

export const isTradingDay = (day) => ![0, 6].includes(utc(day).getUTCDay()) && !marketHolidays(Number(day.slice(0, 4))).has(day)
const nextDay = (day) => iso(new Date(utc(day).getTime() + 86400000))

export function addTradingDays(day, count) {
  let current = day
  for (let left = count; left > 0;) { current = nextDay(current); if (isTradingDay(current)) left -= 1 }
  return current
}

/** Trading days after `from`, up to and including `to`. */
export function tradingDaysBetween(from, to) {
  let count = 0
  for (let day = from; day < to;) { day = nextDay(day); if (isTradingDay(day)) count += 1 }
  return count
}

/** First trading day of the month `months` after the one `day` falls in, when a new list opens. */
export function firstTradingDayAfter(day, months) {
  const [year, month] = day.split('-').map(Number)
  let current = iso(at(year, month - 1 + months, 1))
  while (!isTradingDay(current)) current = nextDay(current)
  return current
}

const validDay = (day) => /^20\d\d-\d\d-\d\d$/.test(day || '') && !Number.isNaN(utc(day).getTime())

/** Everything a holding can be bought for: each Monthly buys idea, then the swing lists. */
export function planOptions(monthly, swing) {
  return [
    ...(monthly?.rules || []).map((rule) => ({ id: rule.id, label: rule.name, months: rule.hold_months, sessions: null, group: 'Monthly buys' })),
    ...Object.entries(swing?.tiers || {}).filter(([, tier]) => tier.target_hold_sessions > 0)
      .map(([key, tier]) => ({ id: `swing-${key}`, label: tier.label, months: null, sessions: tier.target_hold_sessions, group: 'Swing trades' })),
  ]
}

export function planFor(option, purchaseDate) {
  if (!option || !validDay(purchaseDate)) return null
  const { id, label, months, sessions } = option
  return { id, label, months, sessions, since: purchaseDate, due: months ? firstTradingDayAfter(purchaseDate, months) : addTradingDays(purchaseDate, sessions) }
}

/** The plan to start now. A holding bought too long ago (or undated) counts from today instead. */
export function planFromNow(option, purchaseDate, today = todayInNewYork()) {
  const plan = planFor(option, purchaseDate)
  return plan && plan.due >= today ? plan : planFor(option, today)
}

export const customPlan = (due) => (validDay(due) ? { id: 'custom', label: 'My own date', months: null, sessions: null, since: null, due } : null)

/** The idea to offer first: the ticker is on a list and was bought in that list's month. */
export function suggestedPlanId(ticker, purchaseDate, monthly) {
  const list = monthly?.history?.find((entry) => entry.month === String(purchaseDate || '').slice(0, 7))
  return monthly?.rules?.find((rule) => list?.picks?.[rule.id]?.includes(String(ticker || '').trim().toUpperCase()))?.id || ''
}

/** Where a holding stands against its date. `onList` is null until the new list is published. */
export function planStatus(position, monthly, today = todayInNewYork()) {
  const plan = position?.plan
  if (!validDay(plan?.due)) return null
  const days = tradingDaysBetween(today, plan.due)
  const start = validDay(plan.since) ? plan.since : validDay(position.purchaseDate) ? position.purchaseDate : today
  const total = Math.max(1, tradingDaysBetween(start, plan.due))
  const latest = monthly?.history?.at(-1)
  const picks = plan.months && latest?.month >= plan.due.slice(0, 7) ? latest.picks?.[plan.id] : null
  return {
    plan, days, total, due: today >= plan.due, date: shortDay(plan.due),
    used: Math.min(total, Math.max(0, total - days)),
    onList: picks ? picks.includes(position.ticker) : null,
  }
}

/** The same plan again, counted from today. A hand-picked date has no length to repeat. */
export function renewedPlan(plan, today = todayInNewYork()) {
  return plan.months || plan.sessions ? planFor(plan, today) : null
}

export function planAlert(position) {
  const { id, plan, ticker } = position
  return {
    id: `plan-${id}-${plan.due}`, title: `${ticker} is due`, kind: 'plan_due', ticker, url: '/portfolio',
    message: `You bought ${ticker} for “${plan.label}”. Its time was up on ${shortDay(plan.due)}: sell it, or keep it and restart the countdown.`,
  }
}

const escapeText = (text) => String(text).replace(/[\\;,]/g, '\\$&')

/** An all-day calendar entry with a 9:30 reminder, for a phone alert that needs no setup. */
export function planCalendarFile(position) {
  const { plan, ticker, id } = position
  const day = (value) => value.replaceAll('-', '')
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ValueSignal//Holding dates//EN', 'BEGIN:VEVENT',
    `UID:plan-${id}-${plan.due}@valuesignal`, `DTSTAMP:${day(plan.due)}T000000Z`,
    `DTSTART;VALUE=DATE:${day(plan.due)}`, `DTEND;VALUE=DATE:${day(nextDay(plan.due))}`,
    `SUMMARY:${escapeText(`${ticker}: sell or keep`)}`, `DESCRIPTION:${escapeText(`Bought for ${plan.label}.`)}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeText(`${ticker} is due today`)}`, 'TRIGGER;RELATED=START:PT9H30M', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n')
}
