import { atom, read, update } from 'claude-code'
import type {
  CommandRunResult,
  EngineInterface,
  On,
  PluginOptions,
  RenderChildren,
} from 'claude-code'

import { C, fileSize, isChord, parseChord, textOption } from '../lib/format'
import {
  getAccent,
  getButtonInk,
  getButtonTint,
  getTint,
} from '../lib/look'
import { getPlaces, pickFiles } from '../lib/os'
import { NAME } from './guide'
import { dictateInto, spoken } from './mic'

// The agents pane: several agents started and watched from one place. A tab
// to start one, and a tab for each agent, with what it is doing, what it
// answered, a field to tell it something and a button to stop it.
const PANE = '1up-agents'
const NEW = 'new'
// The strip that listens for the pane's keys.
const KEYS = 'tabkeys'
// How often the pane looks again while it is shown.
const TICK_MS = 2500
// The looking stops when the pane closes. Should that go unheard, it stops
// once the pane has not been drawn for this long; the next press resumes it.
const UNSEEN_MS = 30 * 60_000
const ABOUT = 'Run several agents and watch each in its own tab'
// How much of an agent's conversation its tab holds: the last messages,
// each cut where it runs very long, and so many rows in all.
const FEED_MESSAGES = 30
const MESSAGE_ROWS = 80
const FEED_ENTRIES = 160
// What a task can carry along, and how many closed tabs are remembered.
// More than any window has, so the dock is as wide as it may be.
const DOCK_COLUMNS = 400
const FILES_MOST = 10
const FILE_MB_MOST = 25
const CLEARED_MOST = 200

export type AgentRow = {
  id: string
  name: string
  type: string
  status: string
  // What it says it is doing.
  label: string
  model: string
  effort: string
  startTime: number
  tokens: number
  window: number
  cwd: string
}

const agents = atom(
  { plugin: '1up', key: 'agents' } as const,
  {
    tab: NEW,
    list: [],
    feed: [],
    answer: '',
    kinds: ['general-purpose', 'Explore', 'Plan'],
    kind: 'general-purpose',
    model: '',
    effort: '',
    held: '',
    efforts: {},
    tasks: {},
    cleared: [],
    unread: [],
    draft: '',
    files: [],
    isActivityOpen: false,
    now: 0,
    note: '',
  },
  { shape: 'agents-5' },
)

// What the agents button by the prompt shows: how many tabs there are, and
// its light. The band above the prompt reads this and nothing else, so it
// is drawn again only when one of the two changes.
const badge = atom(
  { plugin: '1up', key: 'agentsBadge' } as const,
  { tabs: 0, light: '' },
  { shape: 'badge-1' },
)

// True while the mic listens: the mic button beside the task shows it.
const listening = atom(
  { plugin: '1up', key: 'listening' } as const,
  false,
  { shape: 'listening-1' },
)

// What the "Tell it" field of an agent's tab holds: the agent it is for, the
// text spoken into it and the files that go with the message.
const tell = atom(
  { plugin: '1up', key: 'agentsTell' } as const,
  {
    to: '',
    draft: '',
    files: [],
  },
  { shape: 'tell-1' },
)

// The kinds Claude Code ships, in a word or two.
const KIND_SHORT: Record<string, string> = {
  'general-purpose': 'General',
  Explore: 'Explore, reads only',
  Plan: 'Plan, reads only',
}

// The mic button's face while it listens, as by the prompt.
const PAUSE_FACE = '\u2590 \u258c'

// The choice after this one, round to the first: what a press on a setting
// moves it to.
export function nextOf<T>(all: readonly T[], now: T): T {
  return all[(Math.max(0, all.indexOf(now)) + 1) % all.length] ?? now
}

const MODEL_NAMES = ['fable', 'opus', 'sonnet', 'haiku'] as const
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
const SAME = "this session's"

const MODELS: readonly (readonly [string, string])[] = [
  ['', SAME],
  ...MODEL_NAMES.map(name => [name, name[0]?.toUpperCase() + name.slice(1)] as const),
]

// After the person presses Stop, Claude Code starts nothing a mod asks for
// until they send a message. Whether a refusal is that one.
export const isStopHold = (reason: string): boolean =>
  /stopp?ed/i.test(reason) && /input/i.test(reason)

export const isActive = (status: string): boolean =>
  status === 'pending' || status === 'running' || status === 'waiting'

// One character for where an agent stands.
export const markOf = (status: string): string =>
  status === 'running'
    ? '●'
    : status === 'waiting'
      ? '◐'
      : status === 'pending'
        ? '·'
        : status === 'idle'
          ? '○'
          : status === 'completed'
            ? '✓'
            : status === 'failed'
              ? '✗'
              : '■'

export const elapsed = (ms: number): string => {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  const minutes = Math.floor(seconds / 60)

  return minutes === 0
    ? `${seconds}s`
    : minutes < 60
      ? `${minutes}m ${seconds % 60}s`
      : `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

export const tokensText = (tokens: number, window: number): string => {
  const count =
    tokens >= 1000 ? `${Math.round(tokens / 1000)}k tokens` : `${tokens} tokens`

  return window > 0
    ? `${count} (${Math.round((tokens / window) * 100)}% of its context)`
    : count
}

// The tab a step to the right or left of the one shown, around the ends.
export const stepTab = (
  tabs: readonly string[],
  current: string,
  step: number,
): string => {
  const at = Math.max(0, tabs.indexOf(current))

  return tabs[(at + step + tabs.length) % tabs.length] ?? NEW
}

const firstLine = (text: string, most: number): string => {
  const line = text.trim().split(/\r?\n/)[0]?.trim() ?? ''

  return line.length > most ? `${line.slice(0, most - 1)}…` : line
}

// A tool call as one line: the tool, and the one thing that says what for.
export const describeUse = (
  tool: string,
  input: Record<string, unknown>,
): string => {
  const said = ['command', 'file_path', 'path', 'pattern', 'url', 'query', 'description', 'skill', 'prompt']
    .map(key => input[key])
    .find((value): value is string => typeof value === 'string' && value !== '')

  if (said === undefined) {
    return tool
  }

  return tool === 'Bash' ? `$ ${firstLine(said, 76)}` : `${tool} ${firstLine(said, 70)}`
}

type Said = {
  role: 'user' | 'assistant'
  text: string
  toolUses: readonly {
    tool: string
    input: Record<string, unknown>
    isError?: true
  }[]
}

// One message, cut where it runs very long. It opens with a letter saying
// whose it is (u: what the agent was told, a: what it said), which the pane
// draws by and does not show.
export const feedBlock = (kind: 'u' | 'a', text: string): string => {
  const rows = text.trim().split(/\r?\n/)
  const kept = rows.slice(0, MESSAGE_ROWS).join('\n')

  return rows.length > MESSAGE_ROWS
    ? `${kind}${kept}\n\n… ${rows.length - MESSAGE_ROWS} more lines`
    : `${kind}${kept}`
}

// An agent's conversation as the main chat shows one, oldest first: what
// it was told, what it said in full, and each tool it used (entries opening
// with t).
export const feedOf = (messages: readonly Said[]): string[] =>
  messages
    .flatMap(message => [
      ...(message.text.trim() === ''
        ? []
        : [feedBlock(message.role === 'user' ? 'u' : 'a', message.text)]),
      ...message.toolUses.map(
        use =>
          `t▸ ${describeUse(use.tool, use.input)}${use.isError === true ? '  ✗' : ''}`,
      ),
    ])
    .slice(-FEED_ENTRIES)

// A conversation in the pieces the pane draws: what was told, what was
// said, and each run of steps taken in between as one piece, which folds.
export type FeedPiece =
  | { kind: 'u' | 'a'; text: string }
  | { kind: 't'; steps: string[] }

export const feedPieces = (feed: readonly string[]): FeedPiece[] => {
  const pieces: FeedPiece[] = []

  for (const entry of feed) {
    const last = pieces.at(-1)
    // A step is kept without the mark it opens with.
    const step = entry.slice(1).replace(/^▸ /, '')

    if (!entry.startsWith('t')) {
      pieces.push({ kind: entry.startsWith('u') ? 'u' : 'a', text: entry.slice(1) })
    } else if (last !== undefined && last.kind === 't') {
      last.steps.push(step)
    } else {
      pieces.push({ kind: 't', steps: [step] })
    }
  }

  return pieces
}

// The answers agents gave, by agent, for as long as the mod stays loaded.
const answers = new Map<string, string>()
// The agents seen so far: one the engine has let go of stays in its tab.
const seen = new Map<string, AgentRow>()
// The agents started from this pane: the only ones whose end is announced.
const mine = new Set<string>()
// The effort chosen for each agent, '' for none; and the one chosen for the
// agent being started, until its first turn says which agent that is.
const wanted = new Map<string, string>()
let pending: { prompt: string; effort: (typeof EFFORTS)[number] } | undefined
let timer: { cancel: () => void } | undefined
let drawnAt = 0
// Whether the pane is on screen, as far as the mod has heard.
let isOpen = false
// What the task field holds, as it was last typed or spoken into.
let taskText = ''
// The same for the field that tells an agent something.
let tellText = ''
let tellFor = ''
// A reload empties the maps above: the tabs kept in the state fill them again.
let isSeeded = false

// Agent definitions of the person's own, by file name, beside the built-in
// kinds: this project's, then the ones for every project.
async function loadKinds($: EngineInterface): Promise<string[]> {
  const { claude, sep } = await getPlaces($)
  const cwd = await $.session.cwd()
  const kinds = ['general-purpose', 'Explore', 'Plan']

  for (const dir of [[cwd, '.claude', 'agents'].join(sep), [claude, 'agents'].join(sep)]) {
    for (const entry of await $.fs.list(dir).catch(() => [])) {
      const name = entry.name.replace(/\.md$/i, '')

      if (
        entry.kind === 'file' &&
        name !== entry.name &&
        !kinds.includes(name) &&
        kinds.length < 12
      ) {
        kinds.push(name)
      }
    }
  }

  return kinds
}

// One look or change at a time: a look that began before a change would
// otherwise write what it saw over it.
let line: Promise<unknown> = Promise.resolve()

function inLine<T>(work: () => Promise<T>): Promise<T> {
  const run = line.then(work, work)

  line = run.catch(() => undefined)

  return run
}

// The light on the agents button: yellow where a tab has news nobody has
// looked at yet, else green while an agent works, else none.
export const lightOf = (
  list: readonly AgentRow[],
  unread: readonly string[],
): '' | 'working' | 'attention' =>
  list.some(one => unread.includes(one.id))
    ? 'attention'
    : list.some(one => isActive(one.status))
      ? 'working'
      : ''

async function showBadge(
  $: EngineInterface,
  list: readonly AgentRow[],
  unread: readonly string[],
): Promise<void> {
  const next = { tabs: list.length, light: lightOf(list, unread) }
  const now = await read($, badge)

  if (now.tabs !== next.tabs || now.light !== next.light) {
    await update($, badge, () => next)
  }
}

// Looks at the agents again, and at the one whose tab is shown more closely.
async function look($: EngineInterface): Promise<void> {
  const before = await read($, agents)

  if (!isSeeded) {
    isSeeded = true

    for (const row of before.list) {
      seen.set(row.id, row)
    }
  }

  const found = await $.agent.list().catch(() => [])
  const live = new Set(found.map(one => one.id))
  const cleared = new Set(before.cleared)
  const revived: string[] = []

  for (const one of found) {
    // A closed tab stays closed, until its agent is at work again.
    if (cleared.has(one.id)) {
      if (!isActive(one.status)) {
        continue
      }

      cleared.delete(one.id)
      revived.push(one.id)
    }

    seen.set(one.id, {
      id: one.id,
      name: firstLine(one.name ?? one.description, 40) || one.type,
      type: one.type,
      status: one.status,
      label: one.label,
      model: one.model ?? '',
      effort: one.effort === undefined ? '' : String(one.effort),
      startTime: one.startTime,
      tokens: one.tokenCount,
      window: one.contextWindowSize ?? 0,
      cwd: one.cwd,
    })
  }

  for (const id of cleared) {
    seen.delete(id)
  }

  // One the engine no longer lists has ended, however it stood last.
  for (const [id, row] of seen) {
    if (!live.has(id) && isActive(row.status)) {
      seen.set(id, { ...row, status: 'completed' })
    }
  }

  const list = [...seen.values()].sort((a, b) => a.startTime - b.startTime)
  const ids = new Set(list.map(one => one.id))
  const was = new Map(before.list.map(row => [row.id, row.status]))
  // News: an agent started from the pane that was at work and no longer is.
  const ended = list
    .filter(
      row =>
        before.tasks[row.id] !== undefined &&
        isActive(was.get(row.id) ?? '') &&
        !isActive(row.status),
    )
    .map(row => row.id)
  const tabOf = (now: string): string => (ids.has(now) ? now : NEW)
  // Looked at: the tab that is on screen.
  const unreadOf = (now: readonly string[], tab: string): string[] =>
    [...new Set([...now, ...ended])].filter(
      id => ids.has(id) && !(isOpen && tab === id),
    )
  const tab = tabOf(before.tab)
  const shown = list.find(one => one.id === tab)
  let feed = before.feed
  let answer = before.answer

  if (shown === undefined) {
    feed = []
    answer = ''
  } else if (isOpen) {
    // What it did and said is read only while somebody can see it.
    const rows = await $.session
      .messages({ agentId: shown.id, last: FEED_MESSAGES })
      .catch(() => undefined)
    const said: readonly Said[] =
      rows === undefined || 'deny' in rows ? [] : rows
    const last =
      said.findLast(one => one.role === 'assistant' && one.text.trim() !== '')
        ?.text ?? ''

    feed = feedOf(said)
    answer = answers.get(shown.id) ?? (isActive(shown.status) ? '' : last)

    // Its answer closes the conversation, where the messages do not hold it.
    if (answer.trim() !== '' && answer.trim() !== last.trim()) {
      feed = [...feed, feedBlock('a', answer)]
    }
  }

  const isLive = list.some(one => isActive(one.status))
  const after = {
    ...before,
    tab,
    list,
    feed,
    answer,
    unread: unreadOf(before.unread, tab),
    cleared: before.cleared.filter(id => !revived.includes(id)),
    // The clock moves the times shown, so it is kept still when nothing runs.
    now: isLive || before.now === 0 ? await $.clock.now() : before.now,
  }

  if (JSON.stringify(after) !== JSON.stringify(before)) {
    // Only what was looked at: a choice made meanwhile stays.
    await update($, agents, state => {
      const tabNow = tabOf(state.tab)

      return {
        ...state,
        tab: tabNow,
        list: after.list,
        feed: after.feed,
        answer: after.answer,
        unread: unreadOf(state.unread, tabNow),
        cleared: state.cleared.filter(id => !revived.includes(id)),
        now: after.now,
      }
    })
  }

  await showBadge($, list, (await read($, agents)).unread)
}

function refresh($: EngineInterface): Promise<void> {
  return inLine(() => look($))
}

async function tick($: EngineInterface): Promise<void> {
  // A close that went unheard: not drawn for a long while is not open.
  if (isOpen && (await $.clock.now()) - drawnAt > UNSEEN_MS) {
    isOpen = false
  }

  await refresh($)

  // Nothing on screen and nothing at work: nothing to look for.
  const isBusy = (await read($, agents)).list.some(one => isActive(one.status))

  if (!isOpen && !isBusy) {
    timer?.cancel()
    timer = undefined
  }
}

// Keeps looking for as long as the pane is shown or an agent is at work:
// the button by the prompt carries their light while the pane is closed.
function watch($: EngineInterface): void {
  if (timer !== undefined) {
    return
  }

  timer = $.clock.every(TICK_MS, () => {
    void tick($).catch(() => undefined)
  })
}

async function say($: EngineInterface, note: string): Promise<void> {
  await update($, agents, state => ({ ...state, note }))
}

// Hands the keys back to the strip that switches tabs.
async function focusKeys($: EngineInterface): Promise<void> {
  await $.ui.focus({ requestId: PANE, key: KEYS }).catch(() => undefined)
}

async function focusTask($: EngineInterface): Promise<void> {
  await $.ui.focus({ requestId: PANE, key: 'task' }).catch(() => undefined)
}

// The newest of what the tab holds is at the bottom: that is what shows.
async function showEnd($: EngineInterface): Promise<void> {
  await $.ui.scroll({ in: PANE, to: 'end' }).catch(() => undefined)
}

// The first tab is for typing a task; an agent's is for moving about.
async function focusShown($: EngineInterface): Promise<void> {
  if ((await read($, agents)).tab === NEW) {
    await focusTask($)
  } else {
    await focusKeys($)
  }
}

async function showTab($: EngineInterface, tab: string): Promise<void> {
  await update($, agents, state => ({ ...state, tab, note: '' }))
  await refresh($)
  watch($)
  await focusShown($)
  await showEnd($)
}

// A key the pane's strip heard: the tab beside this one, a tab by its
// number, the first tab, or the field to type in.
export async function agentsKey(
  $: EngineInterface,
  data: unknown,
): Promise<void> {
  const sent: { step?: unknown; jump?: unknown; act?: unknown } =
    typeof data === 'object' && data !== null ? data : {}
  const state = await read($, agents)

  if (typeof sent.step === 'number') {
    await moveTab($, sent.step < 0 ? -1 : 1)
  } else if (typeof sent.jump === 'number') {
    const row = state.list[sent.jump - 1]

    if (row !== undefined) {
      await showTab($, row.id)
    }
  } else if (sent.act === 'new') {
    await showTab($, NEW)
  } else if (sent.act === 'type') {
    await $.ui
      .focus({ requestId: PANE, key: state.tab === NEW ? 'task' : 'tell' })
      .catch(() => undefined)
  }
}

// The tab of the agent at a place in the row, counted from 1.
async function jumpTab($: EngineInterface, place: number): Promise<void> {
  const row = (await read($, agents)).list[place - 1]

  if (row !== undefined) {
    await showTab($, row.id)
  }
}

async function moveTab($: EngineInterface, step: number): Promise<void> {
  const state = await read($, agents)

  await showTab(
    $,
    stepTab([NEW, ...state.list.map(one => one.id)], state.tab, step),
  )
}

// The task as the agent reads it: the files attached to it are named, for
// the agent to read first.
export const withFiles = (
  task: string,
  files: readonly { path: string; size: number }[],
): string =>
  files.length === 0
    ? task
    : `${task}\n\nAttached files: read each one with the Read tool before you start.\n${files
        .map(file => `- ${file.path} (${fileSize(file.size)})`)
        .join('\n')}`

// The mic beside the task field. What is said lands in the field.
async function putTask($: EngineInterface, said: string): Promise<boolean> {
  const next = `${taskText}${spoken(said, taskText)}`

  taskText = next
  await update($, agents, state => ({ ...state, draft: next }))
  await focusTask($)

  return true
}

async function speakTask(
  $: EngineInterface,
  options: PluginOptions,
): Promise<void> {
  const said = await dictateInto(
    $,
    options,
    () => focusTask($),
    heard => putTask($, heard),
  ).catch(() => 'The mic could not be started.')

  // Only what went wrong is said.
  await say($, said)
}

// The file picker beside the task field: what is chosen goes with the task.
async function attachToTask($: EngineInterface): Promise<void> {
  const picked = await pickFiles($, 'Attach files for the agent').catch(
    () => [],
  )
  const state = await read($, agents)
  const { added, skipped } = await checkFiles($, picked, state.files)

  await update($, agents, now => ({
    ...now,
    files: [...now.files, ...added],
    note: skipped.length === 0 ? '' : `Left out: ${skipped.join(', ')}.`,
  }))
  await focusTask($)
}

// The files chosen in the picker that may go along, beside the ones already
// there, and why the others were left out.
async function checkFiles(
  $: EngineInterface,
  picked: readonly string[],
  already: readonly { path: string }[],
): Promise<{ added: { path: string; name: string; size: number }[]; skipped: string[] }> {
  const added: { path: string; name: string; size: number }[] = []
  const skipped: string[] = []

  for (const path of picked) {
    const name = path.split(/[\\/]/).pop() ?? path

    if ([...already, ...added].some(file => file.path === path)) {
      continue
    }

    const stat = await $.fs.stat(path).catch(() => undefined)

    if (stat === undefined || stat.kind !== 'file') {
      skipped.push(`${name} is not a file`)
    } else if (stat.size > FILE_MB_MOST * 1_048_576) {
      skipped.push(`${name} is over ${FILE_MB_MOST} MB`)
    } else if (already.length + added.length >= FILES_MOST) {
      skipped.push(`${name} is past the ${FILES_MOST} file limit`)
    } else {
      added.push({ path, name, size: stat.size })
    }
  }

  return { added, skipped }
}

async function focusTell($: EngineInterface): Promise<void> {
  await $.ui.focus({ requestId: PANE, key: 'tell' }).catch(() => undefined)
}

// The mic beside the "Tell it" field: what is said lands in that field.
async function putTell(
  $: EngineInterface,
  id: string,
  said: string,
): Promise<boolean> {
  const before = tellFor === id ? tellText : ''
  const next = `${before}${spoken(said, before)}`

  tellText = next
  tellFor = id
  await update($, tell, now => ({
    to: id,
    draft: next,
    files: now.to === id ? now.files : [],
  }))
  await focusTell($)

  return true
}

async function speakTell(
  $: EngineInterface,
  options: PluginOptions,
  id: string,
): Promise<void> {
  const said = await dictateInto(
    $,
    options,
    () => focusTell($),
    heard => putTell($, id, heard),
  ).catch(() => 'The mic could not be started.')

  await say($, said)
}

// The file picker beside the "Tell it" field.
async function attachToTell($: EngineInterface, id: string): Promise<void> {
  const picked = await pickFiles($, 'Attach files for the agent').catch(
    () => [],
  )
  const now = await read($, tell)
  const already = now.to === id ? now.files : []
  const { added, skipped } = await checkFiles($, picked, already)

  await update($, tell, () => ({
    to: id,
    draft: tellFor === id ? tellText : '',
    files: [...already, ...added],
  }))
  await say($, skipped.length === 0 ? '' : `Left out: ${skipped.join(', ')}.`)
  await focusTell($)
}

// Starts an agent on a task, in the background, and shows its tab.
async function startAgent($: EngineInterface, task: string): Promise<void> {
  const prompt = task.trim()

  if (prompt === '') {
    await say($, 'Type what the agent should do, then press Enter.')

    return
  }

  const state = await read($, agents)
  const known = new Set(state.list.map(one => one.id))
  const description = firstLine(prompt.split(/\s+/).slice(0, 6).join(' '), 40)
  const model = MODEL_NAMES.find(one => one === state.model)
  const effort = EFFORTS.find(one => one === state.effort)
  const full = withFiles(prompt, state.files)
  // Starting an agent takes no effort, so the one chosen waits here for the
  // agent's first turn, which names the agent it belongs to.
  pending = effort === undefined ? undefined : { prompt: full, effort }

  const started: { deny?: string; agentId?: string } = await $.agent
    .spawn({
      prompt: full,
      description,
      subagentType: state.kind,
      ...(model === undefined ? {} : { model }),
    })
    .catch((error: unknown) => ({
      deny:
        error instanceof Error
          ? error.message
          : 'the agent could not be started',
      agentId: undefined,
    }))

  if (started.deny !== undefined) {
    pending = undefined

    // Held back by a Stop: kept, and started once the person's next message
    // lets it.
    await update($, agents, now => ({
      ...now,
      held: isStopHold(started.deny ?? '') ? prompt : now.held,
      note: isStopHold(started.deny ?? '') ? '' : `Not started: ${started.deny}`,
    }))

    return
  }

  await refresh($)

  // Its id as the engine answered it, else the one agent that is new.
  const list = (await read($, agents)).list
  const id =
    list.find(one => one.id === started.agentId)?.id ??
    list.findLast(one => !known.has(one.id))?.id

  if (id !== undefined) {
    mine.add(id)
    wanted.set(id, effort ?? '')
  }

  pending = undefined
  taskText = ''

  const carried =
    state.files.length === 0
      ? ''
      : ` (+${state.files.length} file${state.files.length === 1 ? '' : 's'})`

  await update($, agents, now => ({
    ...now,
    tab: id ?? now.tab,
    held: now.held === prompt ? '' : now.held,
    draft: '',
    files: [],
    tasks:
      id === undefined
        ? now.tasks
        : { ...now.tasks, [id]: `${prompt}${carried}` },
    efforts:
      id === undefined || effort === undefined
        ? now.efforts
        : { ...now.efforts, [id]: effort },
    note:
      id === undefined
        ? 'Started. Its tab appears once the engine lists it.'
        : 'Started. It works in the background; this tab shows what it does.',
  }))
  await refresh($)
  await focusKeys($)
}

// An agent's turn begins. Where it is the one just started with an effort
// chosen, the effort is its from the first request on.
export async function agentTurnBegan(
  $: EngineInterface,
  agentId: string,
  text: string,
): Promise<void> {
  // Any agent at work lights the button by the prompt, the pane open or not.
  watch($)
  void refresh($).catch(() => undefined)

  if (pending === undefined || text.trim() !== pending.prompt) {
    return
  }

  const { effort } = pending

  pending = undefined
  wanted.set(agentId, effort)
  await update($, agents, now => ({
    ...now,
    efforts: { ...now.efforts, [agentId]: effort },
  }))
}

// The effort chosen for an agent the pane started; undefined for any other.
export async function effortFor(
  $: EngineInterface,
  agentId: string,
): Promise<(typeof EFFORTS)[number] | undefined> {
  let kept = wanted.get(agentId)

  // After a reload the choice is in the state, read once for each agent.
  if (kept === undefined) {
    kept = (await read($, agents)).efforts[agentId] ?? ''
    wanted.set(agentId, kept)
  }

  return EFFORTS.find(one => one === kept)
}

// Starts the agent a Stop held back, where there is one. Called when the
// person's next message starts a turn, and by the pane's own button.
export async function startHeld($: EngineInterface): Promise<void> {
  const { held } = await read($, agents)

  if (held !== '') {
    await startAgent($, held)
  }
}

async function tellAgent(
  $: EngineInterface,
  id: string,
  text: string,
): Promise<void> {
  const held = await read($, tell)
  const files = held.to === id ? held.files : []

  if (text.trim() === '' && files.length === 0) {
    return
  }

  const message = withFiles(
    text.trim() === '' ? 'Read the attached files.' : text.trim(),
    files,
  )
  const sent = await $.session
    .send({ to: { agentId: id }, text: message })
    .catch(() => ({ isDelivered: false as const, reason: 'it could not be reached' }))

  if (sent.isDelivered) {
    tellText = ''
    tellFor = ''
    await update($, tell, () => ({ to: '', draft: '', files: [] }))
  }

  // What was sent shows in the conversation; only a failure is said.
  await say($, sent.isDelivered ? '' : `Not sent: ${sent.reason}`)
  await refresh($)
  // The field keeps the keys: the next message can be typed at once.
  await focusTell($)
  await showEnd($)
}

async function stopAgent($: EngineInterface, id: string): Promise<void> {
  const stopped = await $.tool
    .call({ tool: 'TaskStop', task_id: id })
    .catch((error: unknown) => ({
      deny: error instanceof Error ? error.message : 'it could not be stopped',
    }))

  await say(
    $,
    stopped.deny === undefined ? 'Stopped.' : `Not stopped: ${stopped.deny}`,
  )
  await refresh($)
}

// Closes tabs for good: the engine may go on listing their agents, so the
// ones closed are remembered. A closed agent that works again gets its tab
// back.
async function closeTabs(
  $: EngineInterface,
  ids: readonly string[],
): Promise<void> {
  const gone = new Set(ids)
  const without = (by: Record<string, string>): Record<string, string> =>
    Object.fromEntries(Object.entries(by).filter(([id]) => !gone.has(id)))

  await inLine(async () => {
    for (const id of ids) {
      seen.delete(id)
      answers.delete(id)
      mine.delete(id)
      wanted.delete(id)
    }

    await update($, agents, now => ({
      ...now,
      cleared: [...now.cleared.filter(id => !gone.has(id)), ...ids].slice(
        -CLEARED_MOST,
      ),
      unread: now.unread.filter(id => !gone.has(id)),
      tasks: without(now.tasks),
      efforts: without(now.efforts),
    }))
    await look($)
  })
  await say(
    $,
    ids.length === 0
      ? 'Nothing to close: every agent is still at work.'
      : ids.length === 1
        ? 'Closed.'
        : `Closed ${ids.length} tabs.`,
  )
  await focusShown($)
}

// Closes the tab of every agent that is not at work.
async function clearEnded($: EngineInterface): Promise<void> {
  const { list } = await read($, agents)

  await closeTabs(
    $,
    list.filter(row => !isActive(row.status)).map(row => row.id),
  )
}

// Heard at the end of every turn: an agent's is its answer.
export async function agentTurnDone(
  $: EngineInterface,
  agentId: string | undefined,
  answer: string,
): Promise<void> {
  if (agentId === undefined) {
    return
  }

  answers.set(agentId, answer)

  // The oldest go first: the map holds text, and a session can run long.
  for (const id of answers.keys()) {
    if (answers.size <= 24) break
    answers.delete(id)
  }

  // An answer to a task given in the pane is news, until its tab is seen.
  const state = await read($, agents)
  const isMine = state.tasks[agentId] !== undefined
  const isSeen = isOpen && state.tab === agentId

  if (isMine && !isSeen && !state.unread.includes(agentId)) {
    await update($, agents, now => ({
      ...now,
      unread: [...now.unread.filter(id => id !== agentId), agentId],
    }))
  }

  await refresh($)

  if (!isOpen && isMine) {
    $.ui.toast(
      `Agent done: ${seen.get(agentId)?.name ?? 'an agent'}. /agents shows its answer.`,
    )
  }
}

// Opens the pane. Answers whether a surface drew it.
export async function openAgents($: EngineInterface): Promise<boolean> {
  const kinds = await loadKinds($).catch(() => undefined)

  await update($, agents, state => ({
    ...state,
    kinds: kinds ?? state.kinds,
    note: '',
  }))
  isOpen = true
  await refresh($)
  drawnAt = await $.clock.now()
  watch($)

  const opened = await $.ui.open({
    id: PANE,
    title: `${NAME} · Agents`,
    focus: true,
    closeOnEscape: true,
    placement: 'full',
    // Out of the full seat the pane sits in a dock beside the transcript.
    // Claude Code caps a dock at 45% of the window: this asks for all of it.
    columns: DOCK_COLUMNS,
    rows: 36,
  })

  return opened.isPlaced
}

// /agents and /agent-tabs, run by the command or by Enter on it while a
// turn is under way.
export async function runAgents(
  $: EngineInterface,
): Promise<CommandRunResult> {
  return (await openAgents($).catch(() => false))
    ? {}
    : { text: 'The agents pane needs a wider window.', isTextDisplayOnly: true }
}

export async function startAgents($: EngineInterface): Promise<void> {
  // Claude Code keeps the name for a wizard it has taken out, so the name
  // cannot be registered: the hook below answers the command instead. Where
  // a later version lets the name go, this registers it.
  await $.command
    .register({ name: 'agents', description: ABOUT, immediate: true })
    .catch(() => undefined)
  // A second name, for where the first stays Claude Code's own.
  await $.command.register({
    name: 'agent-tabs',
    description: ABOUT,
    immediate: true,
  })

  // Agents already at work (the mod was loaded again meanwhile) light the
  // button by the prompt from the start.
  await refresh($).catch(() => undefined)

  if ((await read($, agents)).list.some(one => isActive(one.status))) {
    watch($)
  }
}

export const registerAgents = (on: On, options: PluginOptions): void => {
  on('command.run', { command: 'agents' }, async ($, e, next) =>
    (await openAgents($).catch(() => false)) ? {} : next(e),
  )
  on('command.run', { command: 'agent-tabs' }, $ => runAgents($))

  // Closed: the looking goes on only while an agent is at work.
  on('ui.close', { id: PANE }, ($, e, next) => {
    isOpen = false

    return next(e)
  })

  // alt+left and alt+right walk the tabs; alt+n is the tab that starts one.
  // Heard where the pane sits in a dock: seated over the whole window, a
  // pane's keys are not raised, and its tabs are pressed like any button.
  for (const [name, step] of [
    ['alt+right', 1],
    ['alt+left', -1],
    ['alt+n', 0],
  ] as const) {
    const chord = parseChord(name)

    if (chord === undefined) {
      continue
    }

    on(
      'ui.key',
      { component: 'Pane', requestId: PANE, key: chord.key },
      ($, e, next) => {
        if (!isChord(e, chord)) {
          return next(e)
        }

        void (step === 0 ? showTab($, NEW) : moveTab($, step)).catch(
          () => undefined,
        )

        return {}
      },
    )
  }

  // alt and a number is that agent's tab, where the pane sits in a dock.
  for (const place of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
    const chord = parseChord(`alt+${place}`)

    if (chord === undefined) {
      continue
    }

    on(
      'ui.key',
      { component: 'Pane', requestId: PANE, key: chord.key },
      ($, e, next) => {
        if (!isChord(e, chord)) {
          return next(e)
        }

        void jumpTab($, place).catch(() => undefined)

        return {}
      },
    )
  }

  const micSymbol = textOption(options, 'micSymbol', '●')
  // An emoji takes two cells, so it gets one blank less after it.
  const micFace = [...micSymbol].some(
    one => (one.codePointAt(0) ?? 0) >= 0x1f000,
  )
    ? `${micSymbol} `
    : ` ${micSymbol} `

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Input, Markdown, Text } = $.ui.resolve(e)
    // The strip that hears the keys is the terminal's.
    const terminal = e.surface === 'terminal' ? $.ui.resolve(e) : undefined
    const state = await read($, agents)
    const isListening = await read($, listening).catch(() => false)
    const told = await read($, tell).catch(() => ({
      to: '',
      draft: '',
      files: [] as { path: string; name: string; size: number }[],
    }))
    const accent = getAccent()
    const tint = getTint()

    isOpen = true
    drawnAt = await $.clock.now().catch(() => drawnAt)

    // A press has ten seconds; the work goes on behind it.
    const press = (work: () => Promise<unknown>) => () => {
      void work().catch(() => undefined)
    }
    const colorOf = (status: string): string =>
      isActive(status) ? accent : status === 'failed' ? C.red : C.blue

    // A tab with news nobody has looked at yet is yellow.
    const tab = (
      id: string,
      label: string,
      status?: string,
      isUnread = false,
    ) => (
      <Button key={`tab:${id}`} plain onPress={press(() => showTab($, id))}>
        <Text
          color={state.tab === id ? C.ink : isUnread ? C.yellow : accent}
          backgroundColor={state.tab === id ? accent : tint}
          bold={state.tab === id}
        >
          {` ${label}${status === undefined ? '' : ` ${markOf(status)}`} `}
        </Text>
      </Button>
    )

    const action = (key: string, label: string, onPress: () => void) => (
      <Button key={key} plain onPress={onPress}>
        <Text color={accent} backgroundColor={tint}>
          {` ${label} `}
        </Text>
      </Button>
    )

    // A control as the main prompt draws its + and mic: three cells on grey,
    // and a cell at each side that carries the grey out to the edge and
    // takes the button's color while the pointer is over it.
    const grey = getButtonTint()
    const control = (
      key: string,
      label: string,
      face: string,
      color: string,
      onPress: () => void,
    ) => [
      <Text color={grey} inverse hover={{ scope: key, color }}>
        ▏
      </Text>,
      <Button
        key={key}
        plain
        label={label}
        hover={{ scope: key, inverse: true }}
        onPress={onPress}
      >
        <Text color={color} backgroundColor={grey}>
          {face}
        </Text>
      </Button>,
      <Text color={grey} hover={{ scope: key, color }}>
        ▉
      </Text>,
    ]

    // A text field with the + and the mic to its left. A field with no width
    // in cells takes the whole row and pushes the buttons out of sight, so it
    // gets what they leave: the pane's two margins, two controls of five
    // cells, and the gap. The field comes first in the tree and the row is
    // drawn from its far end, so the buttons stand on the left while the
    // element before the field is whatever is above: Up from the field goes
    // there, not through the buttons.
    const fieldWidth = Math.max(20, e.props.bodyColumns - 2 - 10 - 2)
    const withButtons = (
      prefix: string,
      onAttach: () => void,
      onMic: () => void,
      field: RenderChildren,
    ) => (
      <Box flexDirection="row-reverse" justifyContent="flex-end" columnGap={1}>
        <Box width={fieldWidth} flexShrink={1}>
          {field}
        </Box>
        <Box flexDirection="row" flexShrink={0}>
          {control(`${prefix}:attach`, 'attach files', ' + ', getButtonInk(), onAttach)}
          {control(
            `${prefix}:mic`,
            isListening ? 'stop listening' : 'dictate',
            isListening ? PAUSE_FACE : micFace,
            accent,
            onMic,
          )}
        </Box>
      </Box>
    )
    const fileChips = (
      prefix: string,
      files: readonly { path: string; name: string; size: number }[],
      onDrop: (path: string) => void,
    ) =>
      files.length > 0 && (
        <Box flexDirection="row" columnGap={1} flexWrap="wrap">
          {files.map(file => (
            <Button
              key={`${prefix}:${file.path}`}
              plain
              onPress={() => onDrop(file.path)}
            >
              <Text color={C.blue} backgroundColor={tint}>
                {` ▪ ${file.name} `}
              </Text>
              <Text dimColor backgroundColor={tint}>
                {`${fileSize(file.size)} ✕ `}
              </Text>
            </Button>
          ))}
        </Box>
      )

    // One setting of the next agent, in the row under the task field: its
    // name in grey, what it is set to in color. A press moves it on.
    const setting = (
      key: string,
      name: string,
      value: string,
      onPress: () => void,
    ) => (
      <Button key={key} plain onPress={onPress}>
        <Text dimColor backgroundColor={tint}>
          {` ${name} `}
        </Text>
        <Text color={accent} backgroundColor={tint}>
          {`${value} `}
        </Text>
      </Button>
    )

    // The line that moves while an agent works: its mark turns and its
    // seconds count on by themselves, between two looks of the pane.
    const workStrip = (
      Client: NonNullable<typeof terminal>['Client'],
      id: string,
      text: string,
      seconds: number,
      detail: string,
    ) => (
      <Client
        key={`working:${id}`}
        module="../client/working.tsx"
        props={{ id, color: accent, text, seconds, detail }}
        height={1}
      />
    )
    const secondsOf = (row: AgentRow): number =>
      Math.max(0, Math.floor((state.now - row.startTime) / 1000))

    const timeOf = (row: AgentRow): string =>
      `${row.status === 'killed' ? 'stopped' : row.status}${isActive(row.status) ? ` ${elapsed(state.now - row.startTime)}` : ''}`

    const shown = state.list.find(one => one.id === state.tab)
    const running = state.list.filter(one => isActive(one.status)).length
    const hasEnded = state.list.some(one => !isActive(one.status))

    // The pane is laid out as the main chat is: what there is to read stacks
    // up and scrolls, how things stand comes under it, and the field to type
    // in stays at the bottom.

    // The first tab, the part that scrolls: every agent at a glance. A row
    // opens its agent's tab.
    const startingBody = () => (
      <Box flexDirection="column">
        <Box flexDirection="column" marginTop={1}>
          {state.list.length > 0 && (
            <Box flexDirection="row" columnGap={2}>
              <Text dimColor>
                {`■ AGENTS ${running} at work, ${state.list.length} in all`}
              </Text>
              {hasEnded &&
                action('clear', 'Close finished tabs', press(() => clearEnded($)))}
            </Box>
          )}
          {state.list.map((row, index) => (
            <Box paddingLeft={2}>
              <Button
                key={`row:${row.id}`}
                plain
                onPress={press(() => showTab($, row.id))}
              >
                <Text
                  color={
                    state.unread.includes(row.id)
                      ? C.yellow
                      : colorOf(row.status)
                  }
                >
                  {`${markOf(row.status)} `}
                </Text>
                <Text bold>{`${index + 1} ${row.name} `}</Text>
                <Text dimColor>
                  {`${timeOf(row)}${isActive(row.status) && row.label.trim() !== '' ? ` · ${firstLine(row.label, 60)}` : ''}${state.unread.includes(row.id) ? ' · new' : ''}`}
                </Text>
              </Button>
            </Box>
          ))}
        </Box>
        {state.held !== '' && (
          <Box flexDirection="column" marginTop={1}>
            <Box flexDirection="row" columnGap={1}>
              <Text color={accent} bold>
                ■ HELD
              </Text>
              <Text>{firstLine(state.held, 70)}</Text>
              <Text dimColor>starts with your next message</Text>
            </Box>
            <Box flexDirection="row" columnGap={3} paddingLeft={2}>
              {action('held:start', 'Try now', press(() => startHeld($)))}
              {action(
                'held:drop',
                'Drop it',
                press(() => update($, agents, now => ({ ...now, held: '' }))),
              )}
            </Box>
          </Box>
        )}
      </Box>
    )

    // The first tab, the part that stays at the bottom: how the agents at
    // work stand, the files the task carries, the task field with the + and
    // the mic to its left, and under it the next agent's settings in a row.
    const startingFoot = () => (
      <Box flexDirection="column">
        {running > 0 &&
          terminal !== undefined &&
          workStrip(
            terminal.Client,
            'all',
            `${running} agent${running === 1 ? '' : 's'} working`,
            Math.max(
              ...state.list.filter(one => isActive(one.status)).map(secondsOf),
            ),
            '',
          )}
        {isListening && <Text dimColor>listening…</Text>}
        {fileChips('file', state.files, path => {
          void update($, agents, now => ({
            ...now,
            files: now.files.filter(one => one.path !== path),
          })).catch(() => undefined)
        })}
        {withButtons(
          'task',
          press(() => attachToTask($)),
          press(() => speakTask($, options)),
          <Input
            key="task"
            label="Task:"
            placeholder="what the agent should do, then Enter"
            value={state.draft}
            submitLabel="start"
            autoFocus
            onInput={typed => {
              taskText = typed
            }}
            onSubmit={typed => {
              void startAgent($, typed).catch(() => undefined)
            }}
          />,
        )}
        <Box flexDirection="row" columnGap={1} flexWrap="wrap" marginTop={1}>
          {setting(
            'set:kind',
            'kind',
            KIND_SHORT[state.kind] ?? state.kind,
            press(() =>
              update($, agents, now => ({
                ...now,
                kind: nextOf(now.kinds, now.kind),
              })),
            ),
          )}
          {setting(
            'set:model',
            'model',
            MODELS.find(([model]) => model === state.model)?.[1] ?? SAME,
            press(() =>
              update($, agents, now => ({
                ...now,
                model: nextOf(
                  MODELS.map(([model]) => model),
                  now.model,
                ),
              })),
            ),
          )}
          {setting(
            'set:effort',
            'effort',
            state.effort === '' ? SAME : state.effort,
            press(() =>
              update($, agents, now => ({
                ...now,
                effort: nextOf(['', ...EFFORTS], now.effort),
              })),
            ),
          )}
        </Box>
      </Box>
    )

    // An agent's tab, the part that stays at the top: who it is.
    const watchingHead = (row: AgentRow) => {
      const facts = [
        row.type,
        row.model,
        (state.efforts[row.id] ?? row.effort) === ''
          ? ''
          : `${state.efforts[row.id] ?? row.effort} effort`,
      ].filter(part => part !== '')

      return (
        <Box flexDirection="column" marginTop={1}>
          <Box flexDirection="row" columnGap={1}>
            <Text color={colorOf(row.status)}>{markOf(row.status)}</Text>
            <Text bold>{row.name}</Text>
            <Text dimColor>{facts.join(' · ')}</Text>
          </Box>
          {(state.tasks[row.id] ?? '') !== '' && (
            <Box paddingLeft={2} flexDirection="row" columnGap={1}>
              <Text color={accent}>task</Text>
              <Text>{firstLine(state.tasks[row.id] ?? '', 110)}</Text>
            </Box>
          )}
        </Box>
      )
    }

    // The part that scrolls: its conversation, the newest at the bottom, in
    // three weights. What it was told is on a tint, as the main chat shows
    // what you wrote; what it said is drawn as an answer in the main chat is,
    // headings, lists, code and links as such; each tool it used is one dim
    // row under that.
    const proseWidth = Math.max(20, e.props.bodyColumns - 2 - 2)
    const watchingBody = () => (
      <Box flexDirection="column">
        {state.feed.length === 0 && (
          <Box marginTop={1}>
            <Text dimColor>nothing yet</Text>
          </Box>
        )}
        {feedPieces(state.feed).map((piece, at) =>
          piece.kind !== 't' ? (
            piece.kind === 'u' ? (
              <Box marginTop={1}>
                <Text backgroundColor={tint}>{` > ${piece.text} `}</Text>
              </Box>
            ) : (
              <Box flexDirection="row" marginTop={1}>
                <Text color={accent}>{'● '}</Text>
                <Box width={proseWidth} flexShrink={1} flexDirection="column">
                  <Markdown text={piece.text} />
                </Box>
              </Box>
            )
          ) : (
            // The steps between two things it said, folded into one row that
            // names the latest; a press opens every such row, or folds them.
            <Box flexDirection="column" paddingLeft={2} marginTop={1}>
              <Button
                key={`steps:${at}`}
                plain
                onPress={press(() =>
                  update($, agents, now => ({
                    ...now,
                    isActivityOpen: !now.isActivityOpen,
                  })),
                )}
              >
                <Text color={C.blue}>
                  {state.isActivityOpen ? '▾ ' : '▸ '}
                </Text>
                <Text dimColor>
                  {state.isActivityOpen
                    ? `${piece.steps.length} step${piece.steps.length === 1 ? '' : 's'}`
                    : piece.steps.length === 1
                      ? (piece.steps[0] ?? '')
                      : `${piece.steps.length} steps · ${piece.steps.at(-1) ?? ''}`}
                </Text>
              </Button>
              {state.isActivityOpen &&
                piece.steps.map(step => (
                  <Box paddingLeft={2}>
                    <Text dimColor>{step}</Text>
                  </Box>
                ))}
            </Box>
          ),
        )}
      </Box>
    )

    // The part that stays at the bottom: how it stands (the line that moves
    // while it works, as the main chat has one above its prompt), the field
    // to write to it, and what can be done with it.
    const watchingFoot = (row: AgentRow) => (
      <Box flexDirection="column">
        {isActive(row.status) ? (
          terminal !== undefined ? (
            workStrip(
              terminal.Client,
              row.id,
              firstLine(row.label, 90) ||
                (row.status === 'waiting'
                  ? 'Waiting'
                  : row.status === 'pending'
                    ? 'Starting'
                    : 'Thinking'),
              secondsOf(row),
              row.tokens > 0 ? tokensText(row.tokens, 0) : '',
            )
          ) : (
            <Text color={accent}>
              {`${firstLine(row.label, 100) || 'Working'}…`}
            </Text>
          )
        ) : (
          <Box flexDirection="row" columnGap={1}>
            <Text color={colorOf(row.status)}>{markOf(row.status)}</Text>
            <Text dimColor>
              {[
                row.status === 'killed' ? 'stopped' : row.status,
                row.tokens > 0 ? tokensText(row.tokens, row.window) : '',
              ]
                .filter(part => part !== '')
                .join(' · ')}
            </Text>
          </Box>
        )}
        {isListening && <Text dimColor>listening…</Text>}
        {fileChips('tellfile', told.to === row.id ? told.files : [], path => {
          void update($, tell, now => ({
            ...now,
            files: now.files.filter(one => one.path !== path),
          })).catch(() => undefined)
        })}
        {withButtons(
          'tell',
          press(() => attachToTell($, row.id)),
          press(() => speakTell($, options, row.id)),
          <Input
            key="tell"
            label=">"
            placeholder="write to this agent, then Enter"
            value={told.to === row.id ? told.draft : ''}
            submitLabel="send"
            onInput={typed => {
              tellText = typed
              tellFor = row.id
            }}
            onSubmit={typed => {
              void tellAgent($, row.id, typed).catch(() => undefined)
            }}
          />,
        )}
        <Box flexDirection="row" columnGap={2} flexWrap="wrap">
          {(isActive(row.status) || row.status === 'idle') &&
            action('stop', 'Stop it', press(() => stopAgent($, row.id)))}
          {state.answer.trim() !== '' &&
            action(
              'use',
              'Put its answer in the prompt',
              press(async () => {
                await $.prompt.fill({ text: state.answer.trim(), mode: 'insert' })
                await $.ui.close({ id: PANE })
              }),
            )}
          {!isActive(row.status) &&
            action(
              'close',
              'Close this tab',
              press(() => closeTabs($, [row.id])),
            )}
          {hasEnded &&
            action('clear', 'Close finished tabs', press(() => clearEnded($)))}
        </Box>
      </Box>
    )

    // Hears the tab keys: arrows, numbers and n. It has them when an agent's
    // tab opens; from a field, Up hands them to it.
    const keyStrip = (Client: NonNullable<typeof terminal>['Client']) =>
      shown === undefined ? (
        <Client
          key={KEYS}
          module="../client/tabkeys.tsx"
          props={{ color: accent, isNew: true }}
          height={1}
        />
      ) : (
        <Client
          key={KEYS}
          module="../client/tabkeys.tsx"
          props={{ color: accent, isNew: false }}
          height={1}
          autoFocus
        />
      )

    return (
      <Box flexDirection="column" paddingX={1}>
        <Box flexDirection="row" columnGap={1} flexWrap="wrap">
          <Text color={C.ink} backgroundColor={accent} bold>
            {` ▚ ${NAME} `}
          </Text>
          {tab(NEW, '+ New')}
          {state.list.map((row, index) =>
            tab(
              row.id,
              `${index + 1} ${firstLine(row.name, 18)}`,
              row.status,
              state.unread.includes(row.id),
            ),
          )}
        </Box>
        {terminal !== undefined && keyStrip(terminal.Client)}
        {shown !== undefined && watchingHead(shown)}
        <Box overflowY="scroll" flexDirection="column">
          {shown === undefined ? startingBody() : watchingBody()}
        </Box>
        <Box flexDirection="column" marginTop={1}>
          {shown === undefined ? startingFoot() : watchingFoot(shown)}
          <Text color={accent}>{state.note === '' ? ' ' : state.note}</Text>
        </Box>
      </Box>
    )
  })
}
