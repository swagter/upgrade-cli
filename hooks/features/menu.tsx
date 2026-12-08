import type { CommandRunResult } from 'claude-code'
import { atom, read, update } from 'claude-code'
import type {
  EngineInterface,
  On,
  PluginOptions,
  RenderChildren,
} from 'claude-code'

import { C, isChord, parseChord } from '../lib/format'
import { getAccent, getTint } from '../lib/look'
import { getPrefs, setPrefs } from '../lib/prefs'
import type { Prefs } from '../lib/prefs'
import { openAgents } from './agents'
import { playChime } from './chime'
import { openFont } from './font'
import {
  guideKeys,
  guideSections,
  guideText,
  NAME,
  TAGLINE,
} from './guide'
import { openLook } from './look'
import { micStatus, setMicService } from './mic'
import { openSetup } from './setup'
import { openSkills } from './skills'
import { USAGE_NOTE, usageRows } from './usage'

// The menu: one overlay with every choice of the pack as a button, and the
// guide beside it. A press of its button or key opens it at once, also
// while Claude is working, where a typed command would wait its turn.
const PANE = '1up-menu'

type Tab = 'controls' | 'guide'

// The scan follows a state value only from the file that declares it, so
// each file that reads one declares it, the same way everywhere.
const menu = atom(
  { plugin: '1up', key: 'menu' } as const,
  { tab: 'controls', services: [], service: null, note: '' },
  { shape: 'menu-1' },
)

// The choices themselves, where what is drawn by them reads them.
const prefs = atom(
  { plugin: '1up', key: 'prefs' } as const,
  { links: 'figma', chime: 'all', mascot: true },
  { shape: 'prefs-1' },
)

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

// What a piece of the guide's left column is, which decides its color: a
// command, a key, the arguments after a command, or plain words.
export type Piece = { text: string; kind: 'command' | 'key' | 'args' | 'plain' }

const KEY_WORD = /^(?:(?:alt|ctrl|shift|win|cmd)\+\S+|Enter|Backspace|Esc|Tab)$/i

export const guidePieces = (what: string): Piece[] =>
  what.split(', ').flatMap((part, at): Piece[] => {
    const lead: Piece[] = at === 0 ? [] : [{ text: ', ', kind: 'plain' }]

    if (part.startsWith('/')) {
      const [command = '', ...rest] = part.split(' ')

      return [
        ...lead,
        { text: command, kind: 'command' },
        ...(rest.length === 0
          ? []
          : [{ text: ` ${rest.join(' ')}`, kind: 'args' } as const]),
      ]
    }

    const [first = '', ...rest] = part.split(' ')

    return KEY_WORD.test(first)
      ? [
          ...lead,
          { text: first, kind: 'key' },
          ...(rest.length === 0
            ? []
            : [{ text: ` ${rest.join(' ')}`, kind: 'plain' } as const]),
        ]
      : [...lead, { text: part, kind: 'plain' }]
  })

// Puts what the menu shows in step with what is set, with a change on top.
async function refresh(
  $: EngineInterface,
  change: { tab?: Tab; note?: string },
): Promise<void> {
  const status = await micStatus($).catch(() => ({
    services: [],
    service: null,
  }))

  await update($, menu, before => ({
    ...before,
    ...change,
    services: status.services,
    service: status.service,
  }))
  await update($, prefs, () => getPrefs())
}

// Makes a choice: kept across sessions, and drawn by at once.
async function choose(
  $: EngineInterface,
  change: Partial<Prefs>,
  note: string,
): Promise<void> {
  const chosen = await setPrefs($, change)

  await update($, prefs, () => chosen)
  await update($, menu, before => ({ ...before, note }))
}

// Opens the menu on a tab. Answers whether a surface drew it.
export async function openMenu(
  $: EngineInterface,
  tab: Tab,
): Promise<boolean> {
  await refresh($, { tab, note: '' })

  const opened = await $.ui.open({
    id: PANE,
    title: NAME,
    focus: true,
    closeOnEscape: true,
    placement: 'full',
    // Where it is seated beside the transcript instead, as wide as that
    // seat goes, so a command and what it does share a line.
    columns: 120,
    rows: 30,
  })

  return opened.isPlaced
}

// /guide, run by the command or by Enter on it while a turn is under way.
export async function runGuide(
  $: EngineInterface,
  args: string,
  keys: ReturnType<typeof guideKeys>,
): Promise<CommandRunResult> {
  const isOpen =
    args.trim() !== 'text' && (await openMenu($, 'guide').catch(() => false))

  return isOpen ? {} : { text: guideText(keys), isTextDisplayOnly: true }
}

export const registerMenu = (on: On, options: PluginOptions): void => {
  const keys = guideKeys(options)
  const menuChord = parseChord(keys.menu)

  // `/guide` opens the menu on its guide; `/guide text` prints the guide.
  on('command.run', { command: 'guide' }, ($, e) => runGuide($, e.args, keys))

  // The key answers at once and does its work after: a key waits 50 ms.
  if (menuChord !== undefined) {
    on('ui.key', { component: 'Prompt', key: menuChord.key }, ($, e, next) => {
      if (!isChord(e, menuChord)) {
        return next(e)
      }

      void openMenu($, 'controls').catch(() => undefined)

      return {}
    })
  }

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const state = await read($, menu)
    const chosen = await read($, prefs)
    const snapshot = await read($, usage)
    const accent = getAccent()
    const tint = getTint()
    // A press has ten seconds; the work goes on behind it.
    const press = (work: () => Promise<unknown>) => () => {
      void work().catch(() => undefined)
    }
    const said = (note: string) => refresh($, { note })
    // Another pane takes this one's place.
    const leaveFor = (open: () => Promise<unknown>) =>
      press(async () => {
        await $.ui.close({ id: PANE })
        await open()
      })

    const tab = (id: Tab, label: string) => (
      <Button key={`tab:${id}`} plain onPress={press(() => refresh($, { tab: id, note: '' }))}>
        <Text
          color={state.tab === id ? C.ink : accent}
          backgroundColor={state.tab === id ? accent : tint}
          bold={state.tab === id}
        >
          {` ${label} `}
        </Text>
      </Button>
    )

    // One of several choices: a filled mark on the one that stands.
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

    // Something to do, not to choose.
    const action = (key: string, label: string, onPress: () => void) => (
      <Button key={key} plain onPress={onPress}>
        <Text color={accent} backgroundColor={tint}>
          {` ${label} `}
        </Text>
      </Button>
    )

    const row = (title: string, hint: string, items: RenderChildren) => (
      <Box flexDirection="column" marginTop={1}>
        <Box flexDirection="row" columnGap={1}>
          <Text color={accent} bold>
            {`■ ${title.toUpperCase()}`}
          </Text>
          <Text dimColor>{hint}</Text>
        </Box>
        <Box flexDirection="row" columnGap={3} paddingLeft={2} flexWrap="wrap">
          {items}
        </Box>
      </Box>
    )

    const controls = () => {
      const rows = usageRows(snapshot)
      const names = Math.max(...rows.map(one => one.name.length))

      return (
        <Box flexDirection="column">
          {row(
            'Mic',
            'what the mic button dictates with',
            [
            ...state.services.map(one =>
              choice(
                `mic:${one.id}`,
                one.label,
                one.id === state.service,
                press(async () => {
                  await setMicService($, one.id)
                  await said(`Mic: using ${one.label}.`)
                }),
              ),
            ),
            action(
              'open:setup',
              'Wispr Flow setup',
              leaveFor(() => openSetup($)),
            ),
            ],
          )}
          {row('Links', 'which pasted links show as short tags', [
            choice(
              'links:figma',
              'Figma links',
              chosen.links === 'figma',
              press(() => choose($, { links: 'figma' }, 'Link tags: Figma links only.')),
            ),
            choice(
              'links:all',
              'Every link',
              chosen.links === 'all',
              press(() =>
                choose($, { links: 'all' }, 'Link tags: every link, named for its site.'),
              ),
            ),
            choice(
              'links:off',
              'Off',
              chosen.links === 'off',
              press(() => choose($, { links: 'off' }, 'Link tags: off.')),
            ),
          ])}
          {row('Look', 'colors and the terminal font', [
            action('open:look', 'Colors', leaveFor(() => openLook($))),
            action('open:font', 'Font', leaveFor(() => openFont($))),
          ])}
          {row('Skills', 'every skill and where it lives', [
            action(
              'open:skills',
              'Skill manager',
              leaveFor(() => openSkills($, options)),
            ),
          ])}
          {row('Agents', 'run several at once, each in its own tab', [
            action('open:agents', 'Agents', leaveFor(() => openAgents($))),
          ])}
          {row('Chime', 'a soft sound when a task is done', [
            choice(
              'chime:all',
              'Every task',
              chosen.chime === 'all',
              press(() => choose($, { chime: 'all' }, 'Chime: after every task.')),
            ),
            choice(
              'chime:long',
              `Long tasks (${keys.chimeMinutes} min+)`,
              chosen.chime === 'long',
              press(() =>
                choose(
                  $,
                  { chime: 'long' },
                  `Chime: after tasks of ${keys.chimeMinutes} minutes or more.`,
                ),
              ),
            ),
            choice(
              'chime:off',
              'Off',
              chosen.chime === 'off',
              press(() => choose($, { chime: 'off' }, 'Chime: off.')),
            ),
            action(
              'chime',
              'Play it',
              press(async () => {
                await said(
                  (await playChime($))
                    ? 'Chime played.'
                    : 'The chime could not play on this machine.',
                )
              }),
            ),
          ])}
          {row('Mascot', 'the pixel mascot beside the working line', [
            choice(
              'mascot:on',
              'On',
              chosen.mascot,
              press(() => choose($, { mascot: true }, 'Mascot: on.')),
            ),
            choice(
              'mascot:off',
              'Off',
              !chosen.mascot,
              press(() => choose($, { mascot: false }, 'Mascot: off.')),
            ),
          ])}
          <Box flexDirection="column" marginTop={1}>
            <Text color={accent} bold>
              ■ USAGE
            </Text>
            {rows.map(one => (
              <Box flexDirection="row" paddingLeft={2}>
                <Text color={C.blue}>{one.name.padEnd(names + 2)}</Text>
                <Text bold>{one.value}</Text>
                <Text dimColor>{one.note === '' ? '' : `  ${one.note}`}</Text>
              </Box>
            ))}
            <Box paddingLeft={2}>
              <Text dimColor>{USAGE_NOTE}</Text>
            </Box>
          </Box>
        </Box>
      )
    }

    const guide = () => {
      const sections = guideSections(keys)
      const all = sections.flatMap(section => section.rows)
      const wide = Math.max(...all.map(one => one[0].length))
      // Two cells of margin each side, two of indent, two between columns.
      const room = e.props.bodyColumns - 6
      const isSideBySide = all.every(one => wide + 2 + one[1].length <= room)

      return (
        <Box flexDirection="column">
          {sections.map(section => (
            <Box flexDirection="column" marginTop={1}>
              <Text color={accent} bold>
                {`■ ${section.title.toUpperCase()}`}
              </Text>
              {section.rows.map(([what, does]) => (
                <Box flexDirection={isSideBySide ? 'row' : 'column'} paddingLeft={2}>
                <Box flexDirection="row">
                  {guidePieces(what).map(piece =>
                    piece.kind === 'command' ? (
                      <Text color={C.blue} bold>
                        {piece.text}
                      </Text>
                    ) : piece.kind === 'key' ? (
                      <Text color={accent}>{piece.text}</Text>
                    ) : piece.kind === 'args' ? (
                      <Text dimColor>{piece.text}</Text>
                    ) : (
                      <Text>{piece.text}</Text>
                    ),
                  )}
                  {isSideBySide && (
                    <Text>{' '.repeat(wide - what.length + 2)}</Text>
                  )}
                </Box>
                  <Box paddingLeft={isSideBySide ? 0 : 3}>
                    <Text dimColor>{does}</Text>
                  </Box>
                </Box>
              ))}
            </Box>
          ))}
        </Box>
      )
    }

    return (
      <Box flexDirection="column" paddingX={1}>
        <Box flexDirection="row" columnGap={1}>
          <Text color={C.ink} backgroundColor={accent} bold>
            {` ▚ ${NAME} `}
          </Text>
          <Text dimColor>{TAGLINE}</Text>
        </Box>
        <Box flexDirection="row" columnGap={1} marginTop={1}>
          {tab('controls', 'Controls')}
          {tab('guide', 'Guide')}
        </Box>
        <Text dimColor>Tab moves · Enter presses · arrows scroll · Esc closes</Text>
        {state.tab === 'guide' ? guide() : controls()}
        <Box marginTop={1}>
          <Text color={accent}>{state.note}</Text>
        </Box>
      </Box>
    )
  })
}
