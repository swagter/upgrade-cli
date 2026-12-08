import type { CommandRunResult } from 'claude-code'
import { atom, read, update } from 'claude-code'
import type {
  EngineInterface,
  ModelUsage,
  On,
  PluginOptions,
} from 'claude-code'

import type { UpgradePackUsage, UpgradePackWindow } from '../../types'
import { flagOption, shortCount, until } from '../lib/format'

// The scan follows a state value only from the file that declares it, so
// each file that reads one declares it, the same way everywhere.
const usage = atom(
  { plugin: '1up', key: 'usage' } as const,
  {
    context: null,
    fiveHour: null,
    week: null,
    month: '',
    monthTokens: 0,
    sessionTokens: 0,
    totalTokens: 0,
  },
  { shape: 'usage-2' },
)

type Limit = { kind: string; percentUsed: number; resetsAt?: string }

const windowOf = (
  limits: readonly Limit[],
  kind: string,
): UpgradePackWindow | null => {
  const found = limits.find(limit => limit.kind === kind)

  return found === undefined
    ? null
    : { percent: found.percentUsed, resetsAt: found.resetsAt ?? null }
}

const monthOf = (now: number): string => new Date(now).toISOString().slice(0, 7)

const TOTAL = 'tokens:total'

// Adds a turn's tokens to a tally in the store, which every session shares.
async function addTo(
  $: EngineInterface,
  key: string,
  tokens: number,
): Promise<number> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const { value, version } = await $.store.get(key, { isVersioned: true })
    const total = (typeof value === 'number' ? value : 0) + tokens
    const { isSet } = await $.store.set(key, total, { ifVersion: version })

    if (isSet) {
      return total
    }
  }

  return tokens
}

// The tally over every session. The first time it is asked for, it is made
// from the months counted so far, a year back.
async function totalSoFar($: EngineInterface, now: number): Promise<number> {
  const stored = await $.store.get(TOTAL, { isVersioned: true })

  if (typeof stored.value === 'number') {
    return stored.value
  }

  const date = new Date(now)
  let sum = 0

  for (let back = 0; back < 12; back += 1) {
    const month = monthOf(
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - back, 1),
    )
    const tokens = await $.store.get(`tokens:${month}`).catch(() => undefined)

    sum += typeof tokens === 'number' ? tokens : 0
  }

  await $.store.set(TOTAL, sum, { ifVersion: stored.version })

  return sum
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

// A moment as the clock on the wall shows it, with the day for one further off.
const clockTime = (iso: string | null, hasDay: boolean): string => {
  const at = iso === null ? NaN : Date.parse(iso)

  if (!Number.isFinite(at)) {
    return ''
  }

  const date = new Date(at)
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`

  return hasDay ? `${DAYS[date.getDay()] ?? ''} ${time}` : time
}

export type UsageRow = { name: string; value: string; note: string }

// The meter spelled out, a row for each figure: what the card under the
// pointer says.
export const usageRows = (snapshot: UpgradePackUsage): UsageRow[] => {
  const rows: UsageRow[] = [
    {
      name: 'session',
      value: `${shortCount(snapshot.sessionTokens)} tokens`,
      note: 'spent in this session',
    },
    {
      name: 'total',
      value: `${shortCount(snapshot.totalTokens)} tokens`,
      note: `spent in every session, ${shortCount(snapshot.monthTokens)} of it this month`,
    },
  ]
  const limit = (
    name: string,
    window: UpgradePackWindow | null,
    hasDay: boolean,
  ): void => {
    if (window === null) {
      return
    }

    const resets = clockTime(window.resetsAt, hasDay)

    rows.push({
      name,
      value: `${Math.round(window.percent)}% used`,
      note:
        resets === ''
          ? `${Math.max(0, 100 - Math.round(window.percent))}% left`
          : `${Math.max(0, 100 - Math.round(window.percent))}% left, resets ${resets}`,
    })
  }

  limit('5h limit', snapshot.fiveHour, false)
  limit('week limit', snapshot.week, true)

  if (snapshot.context !== null) {
    rows.push({
      name: 'context',
      value: `${snapshot.context}% full`,
      note: "of the model's window in this conversation",
    })
  }

  return rows
}

export const USAGE_NOTE =
  'A token count is input, output and cache writes; cache reads are left out.'

// The whole meter as one line, for where nothing rotates it.
export const meterLine = (snapshot: UpgradePackUsage, now: number): string => {
  const parts = [
    `session ${shortCount(snapshot.sessionTokens)} tokens`,
    `total ${shortCount(snapshot.totalTokens)}`,
    `this month ${shortCount(snapshot.monthTokens)}`,
  ]

  if (snapshot.fiveHour !== null) {
    const left = until(snapshot.fiveHour.resetsAt, now)

    parts.push(
      `5h limit ${Math.round(snapshot.fiveHour.percent)}% used${left === '' ? '' : `, resets in ${left}`}`,
    )
  }

  if (snapshot.week !== null) {
    const left = until(snapshot.week.resetsAt, now)

    parts.push(
      `week limit ${Math.round(snapshot.week.percent)}% used${left === '' ? '' : `, resets in ${left}`}`,
    )
  }

  if (snapshot.context !== null) {
    parts.push(`context ${snapshot.context}% full`)
  }

  return parts.join(' · ')
}

export async function startUsage($: EngineInterface): Promise<void> {
  const now = await $.clock.now()
  const month = monthOf(now)
  const measured = await $.session.usage()
  const stored = await $.store.get(`tokens:${month}`).catch(() => undefined)
  const total = await totalSoFar($, now).catch(() => 0)

  // This runs again when the mod reloads, so the session's count is kept.
  await update($, usage, last => ({
    context: measured.context.percent ?? null,
    fiveHour: windowOf(measured.rateLimits, 'five_hour'),
    week: windowOf(measured.rateLimits, 'seven_day'),
    month,
    monthTokens: typeof stored === 'number' ? stored : 0,
    sessionTokens: last.sessionTokens,
    totalTokens: total,
  }))

  await $.command.register({
    name: 'usage-meter',
    description: 'Show the token usage meter as text',
    immediate: true,
  })
}

// /usage-meter, run by the command or by Enter on it while a turn is under way.
export async function runUsage(
  $: EngineInterface,
): Promise<CommandRunResult> {
  return {
    text: meterLine(await read($, usage), await $.clock.now()),
    isTextDisplayOnly: true,
  }
}

export const registerUsage = (on: On, options: PluginOptions): void => {
  if (!flagOption(options, 'meter', true)) {
    return
  }

  on('session.measure', async ($, e, next) => {
    await update($, usage, last => ({
      ...last,
      context: e.context.percent ?? last.context,
      fiveHour: windowOf(e.rateLimits, 'five_hour') ?? last.fiveHour,
      week: windowOf(e.rateLimits, 'seven_day') ?? last.week,
    }))

    return next(e)
  })

  on('command.run', { command: 'usage-meter' }, ($) => runUsage($))
}

// Adds a finished turn's tokens to the session's count and to the tallies.
export async function countTurn(
  $: EngineInterface,
  spent: ModelUsage | undefined,
): Promise<void> {
  if (spent === undefined) {
    return
  }

  // What was generated and what was newly read; cache reads are left out,
  // since they would count the same context again every request.
  const tokens =
    spent.input_tokens + spent.output_tokens + spent.cache_creation_input_tokens
  const month = monthOf(await $.clock.now())
  const monthTokens = await addTo($, `tokens:${month}`, tokens)
  const totalTokens = await addTo($, TOTAL, tokens)

  await update($, usage, last => ({
    ...last,
    month,
    monthTokens,
    totalTokens,
    sessionTokens: last.sessionTokens + tokens,
  }))
}
