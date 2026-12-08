import { atom, read, update } from 'claude-code'
import type {
  CommandRunResult,
  EngineInterface,
  On,
  RenderChildren,
} from 'claude-code'

import { C, isChord, parseChord } from '../lib/format'
import { getAccent, getTint } from '../lib/look'
import { getPlaces } from '../lib/os'
import { NAME } from './guide'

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
const FEED_LINES = 14
const ANSWER_LINES = 24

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
    now: 0,
    note: '',
  },
  { shape: 'agents-3' },
)

// The kinds Claude Code ships, in plain words.
const KIND_LABELS: Record<string, string> = {
  'general-purpose': 'General: any task',
  Explore: 'Explore: searches and reads, changes nothing',
  Plan: 'Plan: works out an approach, changes nothing',
}

const MODEL_NAMES = ['fable', 'opus', 'sonnet', 'haiku'] as const
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
const SAME = 'Same as this session'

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

// What an agent did lately, oldest first: what it said, each tool it used,
// and what it was told.
export const feedOf = (messages: readonly Said[]): string[] =>
  messages
    .flatMap(message => [
      ...(message.text.trim() === ''
        ? []
        : [
            message.role === 'assistant'
              ? firstLine(message.text, 100)
              : `→ ${firstLine(message.text, 96)}`,
          ]),
      ...message.toolUses.map(
        use =>
          `▸ ${describeUse(use.tool, use.input)}${use.isError === true ? '  ✗' : ''}`,
      ),
    ])
    .slice(-FEED_LINES)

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

// Looks at the agents again, and at the one whose tab is shown more closely.
async function refresh($: EngineInterface): Promise<void> {
  const before = await read($, agents)

  if (!isSeeded) {
    isSeeded = true

    for (const row of before.list) {
      seen.set(row.id, row)
    }
  }

  const found = await $.agent.list().catch(() => [])
  const live = new Set(found.map(one => one.id))

  for (const one of found) {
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

  // One the engine no longer lists has ended, however it stood last.
  for (const [id, row] of seen) {
    if (!live.has(id) && isActive(row.status)) {
      seen.set(id, { ...row, status: 'completed' })
    }
  }

  const list = [...seen.values()].sort((a, b) => a.startTime - b.startTime)
  const tab = list.some(one => one.id === before.tab) ? before.tab : NEW
  const shown = list.find(one => one.id === tab)
  let feed: string[] = []
  let answer = ''

  if (shown !== undefined) {
    const rows = await $.session
      .messages({ agentId: shown.id, last: FEED_LINES })
      .catch(() => undefined)
    const said: readonly Said[] =
      rows === undefined || 'deny' in rows ? [] : rows

    feed = feedOf(said)
    answer =
      answers.get(shown.id) ??
      (isActive(shown.status)
        ? ''
        : (said.findLast(one => one.role === 'assistant' && one.text.trim() !== '')
            ?.text ?? ''))
  }

  const isLive = list.some(one => isActive(one.status))
  const after = {
    ...before,
    tab,
    list,
    feed,
    answer,
    // The clock moves the times shown, so it is kept still when nothing runs.
    now: isLive || before.now === 0 ? await $.clock.now() : before.now,
  }

  if (JSON.stringify(after) !== JSON.stringify(before)) {
    // Only what was looked at: a choice made meanwhile stays.
    await update($, agents, state => ({
      ...state,
      tab: after.tab,
      list: after.list,
      feed: after.feed,
      answer: after.answer,
      now: after.now,
    }))
  }
}

async function tick($: EngineInterface): Promise<void> {
  if ((await $.clock.now()) - drawnAt > UNSEEN_MS) {
    timer?.cancel()
    timer = undefined

    return
  }

  await refresh($)
}

// Keeps looking for as long as the pane is shown.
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

async function showTab($: EngineInterface, tab: string): Promise<void> {
  await update($, agents, state => ({ ...state, tab, note: '' }))
  await refresh($)
  watch($)

  // The first tab is for typing a task; an agent's is for moving about.
  if ((await read($, agents)).tab === NEW) {
    await $.ui.focus({ requestId: PANE, key: 'task' }).catch(() => undefined)
  } else {
    await focusKeys($)
  }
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

async function moveTab($: EngineInterface, step: number): Promise<void> {
  const state = await read($, agents)

  await showTab(
    $,
    stepTab([NEW, ...state.list.map(one => one.id)], state.tab, step),
  )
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
  // Starting an agent takes no effort, so the one chosen waits here for the
  // agent's first turn, which names the agent it belongs to.
  pending = effort === undefined ? undefined : { prompt, effort }

  const started: { deny?: string; agentId?: string } = await $.agent
    .spawn({
      prompt,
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
  await update($, agents, now => ({
    ...now,
    tab: id ?? now.tab,
    held: now.held === prompt ? '' : now.held,
    tasks: id === undefined ? now.tasks : { ...now.tasks, [id]: prompt },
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
  if (text.trim() === '') {
    return
  }

  const sent = await $.session
    .send({ to: { agentId: id }, text: text.trim() })
    .catch(() => ({ isDelivered: false as const, reason: 'it could not be reached' }))

  await say($, sent.isDelivered ? 'Sent.' : `Not sent: ${sent.reason}`)
  await refresh($)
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

// Takes the agents that have ended out of the tabs.
async function clearEnded($: EngineInterface): Promise<void> {
  for (const [id, row] of seen) {
    if (!isActive(row.status) && row.status !== 'idle') {
      seen.delete(id)
      answers.delete(id)
    }
  }

  await refresh($)
  await say($, 'Cleared.')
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

  if (timer !== undefined) {
    // The pane is open: its tab shows the answer.
    await refresh($)
  } else if (mine.has(agentId)) {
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
  await refresh($)
  drawnAt = await $.clock.now()
  watch($)

  const opened = await $.ui.open({
    id: PANE,
    title: `${NAME} · Agents`,
    focus: true,
    closeOnEscape: true,
    placement: 'full',
    columns: 120,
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
}

export const registerAgents = (on: On): void => {
  on('command.run', { command: 'agents' }, async ($, e, next) =>
    (await openAgents($).catch(() => false)) ? {} : next(e),
  )
  on('command.run', { command: 'agent-tabs' }, $ => runAgents($))

  // Closed: nothing is looked at until it opens again.
  on('ui.close', { id: PANE }, ($, e, next) => {
    timer?.cancel()
    timer = undefined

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

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Input, Text } = $.ui.resolve(e)
    // The strip that hears the keys is the terminal's.
    const terminal = e.surface === 'terminal' ? $.ui.resolve(e) : undefined
    const state = await read($, agents)
    const accent = getAccent()
    const tint = getTint()

    drawnAt = await $.clock.now().catch(() => drawnAt)

    // A press has ten seconds; the work goes on behind it.
    const press = (work: () => Promise<unknown>) => () => {
      void work().catch(() => undefined)
    }
    const colorOf = (status: string): string =>
      isActive(status) ? accent : status === 'failed' ? C.red : C.blue

    const tab = (id: string, label: string, status?: string) => (
      <Button key={`tab:${id}`} plain onPress={press(() => showTab($, id))}>
        <Text
          color={state.tab === id ? C.ink : accent}
          backgroundColor={state.tab === id ? accent : tint}
          bold={state.tab === id}
        >
          {` ${label}${status === undefined ? '' : ` ${markOf(status)}`} `}
        </Text>
      </Button>
    )

    const choice = (
      key: string,
      label: string,
      isOn: boolean,
      onPress: () => void,
    ) => (
      <Button key={key} plain onPress={onPress}>
        <Text color={isOn ? accent : C.blue}>{isOn ? '■ ' : '▪ '}</Text>
        <Text bold={isOn} dimColor={!isOn}>
          {label}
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

    const section = (title: string, hint: string, items: RenderChildren) => (
      <Box flexDirection="column" marginTop={1}>
        <Box flexDirection="row" columnGap={1}>
          <Text color={accent} bold>
            {`■ ${title}`}
          </Text>
          <Text dimColor>{hint}</Text>
        </Box>
        <Box flexDirection="row" columnGap={3} paddingLeft={2} flexWrap="wrap">
          {items}
        </Box>
      </Box>
    )

    const timeOf = (row: AgentRow): string =>
      `${row.status}${isActive(row.status) ? ` ${elapsed(state.now - row.startTime)}` : ''}`

    // The tab that starts an agent, with every agent at a glance under it.
    const starting = () => {
      const running = state.list.filter(one => isActive(one.status)).length

      return (
        <Box flexDirection="column">
          <Box flexDirection="column" marginTop={1}>
            <Box flexDirection="row" columnGap={1}>
              <Text color={accent} bold>
                ■ NEW AGENT
              </Text>
              <Text dimColor>
                say what it should do and press Enter. It works in the
                background, in a tab of its own, while you carry on.
              </Text>
            </Box>
            <Box paddingLeft={2}>
              <Input
                key="task"
                label="Task:"
                placeholder="for example: find where the login form is checked"
                value=""
                submitLabel="start"
                autoFocus
                onSubmit={typed => {
                  void startAgent($, typed).catch(() => undefined)
                }}
              />
            </Box>
          </Box>
          <Box flexDirection="row" columnGap={1} marginTop={1}>
            <Text color={accent} bold>
              ■ OPTIONS
            </Text>
            <Text dimColor>
              not needed: left as they are, it is a normal agent like the ones
              Claude starts
            </Text>
          </Box>
          {section(
            'KIND',
            'what it may do',
            state.kinds.map(kind =>
              choice(
                `kind:${kind}`,
                KIND_LABELS[kind] ?? kind,
                state.kind === kind,
                press(() => update($, agents, now => ({ ...now, kind }))),
              ),
            ),
          )}
          {section(
            'MODEL',
            'what it runs on',
            MODELS.map(([model, label]) =>
              choice(
                `model:${model}`,
                label,
                state.model === model,
                press(() => update($, agents, now => ({ ...now, model }))),
              ),
            ),
          )}
          {section(
            'EFFORT',
            'how hard it thinks',
            [['', SAME] as const, ...EFFORTS.map(one => [one, one] as const)].map(
              ([effort, label]) =>
                choice(
                  `effort:${effort}`,
                  label,
                  state.effort === effort,
                  press(() => update($, agents, now => ({ ...now, effort }))),
                ),
            ),
          )}
          {state.held !== '' && (
            <Box flexDirection="column" marginTop={1}>
              <Box flexDirection="row" columnGap={1}>
                <Text color={accent} bold>
                  ■ HELD
                </Text>
                <Text>{firstLine(state.held, 90)}</Text>
              </Box>
              <Box paddingLeft={2}>
                <Text dimColor>
                  After a Stop, Claude Code starts nothing new until you send a
                  message. This agent starts with your next one.
                </Text>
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
          <Box flexDirection="column" marginTop={1}>
            <Box flexDirection="row" columnGap={1}>
              <Text color={accent} bold>
                ■ ALL AGENTS
              </Text>
              <Text dimColor>
                {state.list.length === 0
                  ? 'none yet'
                  : `${running} at work, ${state.list.length} in all`}
              </Text>
            </Box>
            {state.list.map((row, index) => (
              <Box flexDirection="row" paddingLeft={2} columnGap={1}>
                <Text color={colorOf(row.status)}>{markOf(row.status)}</Text>
                <Text bold>{`${index + 1} ${row.name}`}</Text>
                <Text dimColor>{timeOf(row)}</Text>
                <Text dimColor>{isActive(row.status) ? firstLine(row.label, 60) : ''}</Text>
              </Box>
            ))}
          </Box>
        </Box>
      )
    }

    // One agent's tab: where it stands, what it did, what it answered.
    const watching = (row: AgentRow) => {
      const answer = state.answer.trim().split(/\r?\n/)
      const facts = [
        row.type,
        row.model,
        (state.efforts[row.id] ?? row.effort) === ''
          ? ''
          : `${state.efforts[row.id] ?? row.effort} effort`,
        timeOf(row),
        row.tokens > 0 ? tokensText(row.tokens, row.window) : '',
      ].filter(part => part !== '')

      return (
        <Box flexDirection="column">
          <Box flexDirection="row" columnGap={1} marginTop={1}>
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
          {isActive(row.status) && row.label.trim() !== '' && (
            <Box paddingLeft={2} flexDirection="row" columnGap={1}>
              <Text color={accent}>now</Text>
              <Text>{firstLine(row.label, 110)}</Text>
            </Box>
          )}
          <Box flexDirection="column" marginTop={1}>
            <Text color={accent} bold>
              ■ ACTIVITY
            </Text>
            {state.feed.length === 0 && (
              <Box paddingLeft={2}>
                <Text dimColor>nothing yet</Text>
              </Box>
            )}
            {state.feed.map(line => (
              <Box paddingLeft={2}>
                <Text
                  color={line.startsWith('▸') ? C.blue : undefined}
                  dimColor={!line.startsWith('▸')}
                >
                  {line}
                </Text>
              </Box>
            ))}
          </Box>
          {state.answer.trim() !== '' && (
            <Box flexDirection="column" marginTop={1}>
              <Text color={accent} bold>
                ■ ANSWER
              </Text>
              {answer.slice(0, ANSWER_LINES).map(line => (
                <Box paddingLeft={2}>
                  <Text>{line}</Text>
                </Box>
              ))}
              {answer.length > ANSWER_LINES && (
                <Box paddingLeft={2}>
                  <Text dimColor>{`… ${answer.length - ANSWER_LINES} more lines: put it in the prompt to read it all`}</Text>
                </Box>
              )}
            </Box>
          )}
          <Box marginTop={1}>
            <Input
              key="tell"
              label="Tell it:"
              placeholder="a message for this agent, then Enter"
              value=""
              submitLabel="send"
              onSubmit={typed => {
                void tellAgent($, row.id, typed).catch(() => undefined)
              }}
            />
          </Box>
          <Box flexDirection="row" columnGap={3} marginTop={1}>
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
            {action('clear', 'Clear ended agents', press(() => clearEnded($)))}
          </Box>
        </Box>
      )
    }

    const shown = state.list.find(one => one.id === state.tab)
    // Holds the keys when the pane opens: arrows, numbers, n and Enter.
    // On the first tab the task field has the keys instead.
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
        <Box flexDirection="row" columnGap={1}>
          <Text color={C.ink} backgroundColor={accent} bold>
            {` ▚ ${NAME} `}
          </Text>
          <Text dimColor>agents: start several, watch each in its tab</Text>
        </Box>
        <Box flexDirection="row" columnGap={1} marginTop={1} flexWrap="wrap">
          {tab(NEW, '+ New')}
          {state.list.map((row, index) =>
            tab(row.id, `${index + 1} ${firstLine(row.name, 18)}`, row.status),
          )}
        </Box>
        {terminal === undefined ? (
          <Text dimColor>click a tab, or Tab to it and press Enter</Text>
        ) : (
          keyStrip(terminal.Client)
        )}
        {shown === undefined ? starting() : watching(shown)}
        <Box marginTop={1}>
          <Text color={accent}>{state.note}</Text>
        </Box>
      </Box>
    )
  })
}
