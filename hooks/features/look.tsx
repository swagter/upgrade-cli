import type { CommandRunResult } from 'claude-code'
import { atom, read, update } from 'claude-code'
import type { EngineInterface, On } from 'claude-code'

import { C } from '../lib/format'
import { highlight } from '../lib/highlight'
import type { Run } from '../lib/highlight'
import {
  ACCENTS,
  CODE_PALETTES,
  getTint,
  isAccentName,
  isCodeName,
  isLightTheme,
  readTheme,
  setAccent,
  setBase,
} from '../lib/look'
import type { AccentName, CodeName } from '../lib/look'
import { getMachine, getPlaces } from '../lib/os'

// The scan follows a state value only from the file that declares it, so
// each file that reads one declares it, the same way everywhere.
const look = atom(
  { plugin: '1up', key: 'look' } as const,
  { accent: 'orange', code: 'engine', dimLines: false, note: '' },
  { shape: 'look-1' },
)

const PANE = '1up-look'
const STORE_KEY = 'look'
const THEME = 'custom:1up'
const BASES = [
  'dark',
  'light',
  'dark-daltonized',
  'light-daltonized',
  'dark-ansi',
  'light-ansi',
]

const SAMPLE = [
  '// greet everyone on the list',
  'function greet(names: string[]) {',
  '  const count = names.length + 1',
  '  return `hello, ${count} of you`',
  '}',
].join('\n')

// What is kept between sessions: the choices, the theme that stood before
// this one took its place, and what this one is built on.
type Saved = {
  accent: AccentName
  code: CodeName
  dimLines: boolean
  previousTheme: string | null
  base: string
  inherited: Record<string, string>
}

let saved: Saved = {
  accent: 'orange',
  code: 'engine',
  dimLines: false,
  previousTheme: null,
  base: 'dark',
  inherited: {},
}
let isTyping = false

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const colorsOf = (value: unknown): Record<string, string> =>
  Object.fromEntries(
    Object.entries(isRecord(value) ? value : {}).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  )

async function themesDir($: EngineInterface): Promise<string> {
  const { claude, sep } = await getPlaces($)

  return [claude, 'themes'].join(sep)
}

// Writes this mod's theme file: the base the person had, their accent, and
// the prompt's lines dimmed while nothing is typed.
async function writeTheme($: EngineInterface): Promise<void> {
  const { sep } = await getMachine($)
  const overrides = { ...saved.inherited }

  if (saved.accent !== 'orange') {
    const accent = ACCENTS[saved.accent]

    overrides.claude = accent.main
    overrides.claudeShimmer = accent.soft
    overrides.briefLabelClaude = accent.main
  }

  if (saved.dimLines && !isTyping) {
    const dim = isLightTheme() ? '#D5D5D5' : '#4A4A4A'

    overrides.promptBorder = dim
    overrides.promptBorderShimmer = dim
  }

  await $.fs.write(
    `${await themesDir($)}${sep}1up.json`,
    `${JSON.stringify({ name: '1UP', base: saved.base, overrides }, null, 2)}\n`,
  )
}

// Builds this mod's theme on the one the person has, and switches to it.
async function adoptTheme(
  $: EngineInterface,
  current: string,
): Promise<string> {
  const { sep } = await getMachine($)
  const dir = await themesDir($)
  const hadFolder = await $.fs.exists(dir).catch(() => false)

  saved.previousTheme = current
  saved.base = BASES.includes(current) ? current : 'dark'
  saved.inherited = {}

  if (current.startsWith('custom:')) {
    const text = await $.fs
      .read(`${dir}${sep}${current.slice('custom:'.length)}.json`)
      .catch(() => '{}')
    const theirs: unknown = await Promise.resolve()
      .then(() => JSON.parse(text) as unknown)
      .catch(() => ({}))

    if (isRecord(theirs)) {
      saved.base = typeof theirs.base === 'string' ? theirs.base : 'dark'
      saved.inherited = colorsOf(theirs.overrides)
    }
  }

  setBase(saved.base)
  await writeTheme($)

  const set = await $.config
    .set({ key: 'theme', value: THEME })
    .catch(() => undefined)

  if (set === undefined || set.deny !== undefined) {
    return 'Pick "1UP" in /theme to see it.'
  }

  return hadFolder
    ? ''
    : 'Restart Claude Code once so it sees the new theme folder.'
}

type Change = Partial<Pick<Saved, 'accent' | 'code' | 'dimLines'>>

async function apply($: EngineInterface, change: Change): Promise<string> {
  saved = { ...saved, ...change }
  setAccent(saved.accent)

  const current = await readTheme($)
  const needsTheme = saved.accent !== 'orange' || saved.dimLines
  let note = ''

  if (needsTheme && current !== THEME) {
    note = await adoptTheme($, current)
  } else if (needsTheme) {
    await writeTheme($)
  } else if (current === THEME && saved.previousTheme !== null) {
    await $.config
      .set({ key: 'theme', value: saved.previousTheme })
      .catch(() => undefined)
    setBase(saved.previousTheme)
    saved.previousTheme = null
  }

  await $.store.set(STORE_KEY, saved)
  await update($, look, () => ({
    accent: saved.accent,
    code: saved.code,
    dimLines: saved.dimLines,
    note,
  }))

  return note
}

// Whether the prompt box holds a draft, as the last change left it.
export const hasDraft = (): boolean => isTyping

// The prompt's lines stand out again while a draft is in the box.
export function setTyping($: EngineInterface, isNow: boolean): void {
  const hasChanged = isNow !== isTyping

  isTyping = isNow

  if (hasChanged && saved.dimLines) {
    void writeTheme($).catch(() => undefined)
  }
}

export async function startLook($: EngineInterface): Promise<void> {
  const stored = await $.store.get(STORE_KEY).catch(() => undefined)

  if (isRecord(stored)) {
    saved = {
      accent: isAccentName(stored.accent) ? stored.accent : 'orange',
      code: isCodeName(stored.code) ? stored.code : 'engine',
      dimLines: stored.dimLines === true,
      previousTheme:
        typeof stored.previousTheme === 'string' ? stored.previousTheme : null,
      base: typeof stored.base === 'string' ? stored.base : 'dark',
      inherited: colorsOf(stored.inherited),
    }
  }

  isTyping = false
  setAccent(saved.accent)

  if ((await readTheme($)) === THEME) {
    setBase(saved.base)
    await writeTheme($).catch(() => undefined)
  }

  await update($, look, () => ({
    accent: saved.accent,
    code: saved.code,
    dimLines: saved.dimLines,
    note: '',
  }))
  await $.command.register({
    name: 'look',
    description: 'Colors of the interface (ui) and of code in replies (code)',
    argumentHint: '[ui <color | lines> | code <colors> | reset]',
    immediate: true,
  })
}

// What a `/look` line asks for. The part that is changed comes first: `ui`
// for the interface (its accent color, its prompt lines) or `code` for the
// colors of code in replies. A color by itself is taken for its own part.
export type LookRequest =
  | { kind: 'accent'; name: AccentName }
  | { kind: 'code'; name: CodeName }
  | { kind: 'lines' }
  | { kind: 'reset' }
  | { kind: 'open' }
  | { kind: 'unknown'; said: string }

const UI_HELP = 'Use /look ui orange, blue or purple, or /look ui lines.'
const CODE_HELP = 'Use /look code warm, ocean, violet or default.'

export const lookRequest = (args: string): LookRequest => {
  const [first = '', second = ''] = args.trim().toLowerCase().split(/\s+/)
  const codeName = (word: string) => (word === 'default' ? 'engine' : word)

  if (first === '') {
    return { kind: 'open' }
  }

  if (first === 'reset') {
    return { kind: 'reset' }
  }

  if (first === 'ui') {
    return second === ''
      ? { kind: 'open' }
      : second === 'lines'
        ? { kind: 'lines' }
        : isAccentName(second)
          ? { kind: 'accent', name: second }
          : { kind: 'unknown', said: `No UI color named "${second}". ${UI_HELP}` }
  }

  if (first === 'code') {
    const name = codeName(second)

    return second === ''
      ? { kind: 'open' }
      : isCodeName(name)
        ? { kind: 'code', name }
        : { kind: 'unknown', said: `No code colors named "${second}". ${CODE_HELP}` }
  }

  // A color by itself, as the command first took them.
  if (first === 'lines') {
    return { kind: 'lines' }
  }

  if (isAccentName(first)) {
    return { kind: 'accent', name: first }
  }

  if (isCodeName(first)) {
    return { kind: 'code', name: first }
  }

  return { kind: 'unknown', said: `${UI_HELP} ${CODE_HELP}` }
}

// Opens the colors pane.
export async function openLook($: EngineInterface): Promise<void> {
  await $.ui.open({
    id: PANE,
    title: 'Look',
    focus: true,
    closeOnEscape: true,
    rows: 24,
    columns: 64,
  })
}

// /look, run by the command or by Enter on it while a turn is under way.
export async function runLook(
  $: EngineInterface,
  args: string,
): Promise<CommandRunResult> {
  const wanted = args.trim().toLowerCase()
  const said = (note: string, done: string) => ({
    text: note === '' ? done : `${done} ${note}`,
    isTextDisplayOnly: true as const,
  })

  const request = lookRequest(wanted)

  if (request.kind === 'accent') {
    return said(
      await apply($, { accent: request.name }),
      `UI accent: ${request.name}.`,
    )
  }

  if (request.kind === 'code') {
    return said(
      await apply($, { code: request.name }),
      `Code colors: ${request.name === 'engine' ? 'default' : request.name}.`,
    )
  }

  if (request.kind === 'lines') {
    const note = await apply($, { dimLines: !saved.dimLines })

    return said(
      note,
      saved.dimLines
        ? 'UI: prompt lines dim until you type.'
        : 'UI: prompt lines back to normal.',
    )
  }

  if (request.kind === 'reset') {
    const note = await apply($, {
      accent: 'orange',
      code: 'engine',
      dimLines: false,
    })

    return said(note, 'Look reset.')
  }

  if (request.kind === 'unknown') {
    return said('', request.said)
  }

  await openLook($)

  return {}
}

export const registerLook = (on: On): void => {
  on('command.run', { command: 'look' }, ($, e) => runLook($, e.args))

  on('prompt.change', ($, e, next) => {
    setTyping($, e.text !== '')

    return next(e)
  })

  on('ui.render', { component: 'CodeBlock' }, async ($, e, next) => {
    const { code } = await read($, look)

    if (code === 'engine' || !e.props.isClosed) {
      return next(e)
    }

    const lines = highlight(
      e.props.source,
      e.props.language,
      CODE_PALETTES[code],
    )

    if (lines === null) {
      return next(e)
    }

    const { Box, Text } = $.ui.resolve(e)
    const draw = (run: Run) =>
      run.color === undefined ? run.text : <Text color={run.color}>{run.text}</Text>

    return (
      <Box flexDirection="column">
        {lines.map(runs => (
          <Text>{runs.length === 0 ? ' ' : runs.map(draw)}</Text>
        ))}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Code, Text } = $.ui.resolve(e)
    const state = await read($, look)
    const tint = getTint()
    const accent = ACCENTS[state.accent].main
    const sample =
      state.code === 'engine'
        ? null
        : highlight(SAMPLE, 'ts', CODE_PALETTES[state.code])
    const draw = (run: Run) =>
      run.color === undefined ? run.text : <Text color={run.color}>{run.text}</Text>
    const accents: AccentName[] = ['orange', 'blue', 'purple']
    const codes: CodeName[] = ['engine', 'warm', 'ocean', 'violet']

    return (
      <Box flexDirection="column">
        <Box flexDirection="row">
          <Text color={C.ink} backgroundColor={accent}>
            {' ▚ LOOK '}
          </Text>
        </Box>
        <Box marginTop={1}>
          <Text color={accent} bold>
            ■ UI
          </Text>
          <Text dimColor>{'  /look ui'}</Text>
        </Box>
        <Text dimColor>Accent color</Text>
        <Box backgroundColor={tint} paddingX={1} flexDirection="row" columnGap={3}>
          {accents.map(name => (
            <Button
              key={`accent:${name}`}
              plain
              onPress={() => apply($, { accent: name })}
            >
              <Text color={ACCENTS[name].main}>
                {name === state.accent ? '■ ' : '▪ '}
              </Text>
              {name}
            </Button>
          ))}
        </Box>
        <Text dimColor>Prompt lines</Text>
        <Box backgroundColor={tint} paddingX={1}>
          <Button
            key="lines"
            plain
            onPress={() => apply($, { dimLines: !state.dimLines })}
          >
            <Text color={accent}>{state.dimLines ? '■ ' : '□ '}</Text>
            dim until you type
          </Button>
        </Box>
        <Box marginTop={1}>
          <Text color={accent} bold>
            ■ CODE
          </Text>
          <Text dimColor>{'  /look code'}</Text>
        </Box>
        <Text dimColor>Colors of code in replies</Text>
        <Box backgroundColor={tint} paddingX={1} flexDirection="row" columnGap={3}>
          {codes.map(name => (
            <Button
              key={`code:${name}`}
              plain
              onPress={() => apply($, { code: name })}
            >
              <Text color={name === 'engine' ? C.blue : CODE_PALETTES[name].keyword}>
                {name === state.code ? '■ ' : '▪ '}
              </Text>
              {name === 'engine' ? 'default' : name}
            </Button>
          ))}
        </Box>
        <Box flexDirection="column" paddingX={1} marginY={1}>
          {sample === null ? (
            <Code source={SAMPLE} language="ts" />
          ) : (
            sample.map(runs => (
              <Text>{runs.length === 0 ? ' ' : runs.map(draw)}</Text>
            ))
          )}
        </Box>
        <Box marginTop={1}>
          <Button
            key="reset"
            onPress={() =>
              apply($, { accent: 'orange', code: 'engine', dimLines: false })
            }
          >
            Reset
          </Button>
        </Box>
        {state.note !== '' && <Text color={accent}>{state.note}</Text>}
      </Box>
    )
  })
}
