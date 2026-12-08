import { registerSetup } from './features/setup'
import {
  AUTHOR_LINK,
  guideKeys,
  quickRows,
  THANKS_WORDS,
  welcomeLine,
} from './features/guide'
import { C } from './lib/format'
import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import {
  agentTurnBegan,
  agentTurnDone,
  effortFor,
  registerAgents,
  startAgents,
  startHeld,
} from './features/agents'
import { registerAsk } from './features/ask'
import { registerRules } from './features/rules'
import { turnBegan, turnEnded } from './features/instant'
import { registerAttach, startAttach } from './features/attach'
import { chimeAfter, registerChime, startChime } from './features/chime'
import { refreshGlyphs, registerFont, startFont } from './features/font'
import { startGuide } from './features/guide'
import { registerLook, startLook } from './features/look'
import { registerMenu } from './features/menu'
import { hasWisprFlow, registerMic, startMic } from './features/mic'
import { registerSkills, startSkills } from './features/skills'
import {
  countTurn,
  registerUsage,
  startUsage,
  USAGE_NOTE,
  usageRows,
} from './features/usage'
import { flagOption, setKeyboard, textOption } from './lib/format'
import { getMachine } from './lib/os'
import { loadPrefs } from './lib/prefs'
import {
  ACCENTS,
  getAccent,
  getButtonTint,
  hasFineGlyphs,
  readTheme,
  setGlyphMode,
} from './lib/look'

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

// The welcome's row in the conversation.
const WELCOME = 'welcome'

// The choices made in the menu; the mascot is drawn by one of them.
const prefs = atom(
  { plugin: '1up', key: 'prefs' } as const,
  { links: 'figma', chime: 'all', mascot: true },
  { shape: 'prefs-1' },
)

// The meter's width in cells: the level and its label, the cooldown.
// The meter's width: the token count, and the room of each limit's bar.
const meterWidth = (hasFiveHour: boolean, hasWeek: boolean): number =>
  16 + (hasFiveHour ? 14 : 0) + (hasWeek ? 16 : 0)

// The look into the terminal's font, started once for each load of this
// module: a drawing that comes before it has ended waits for it.
let glyphs: Promise<void> | undefined

export const register: Register = (on, options) => {
  setGlyphMode(textOption(options, 'mascotStyle', 'auto'))
  const hasMeter = flagOption(options, 'meter', true)
  const hidesWhenAway = flagOption(options, 'hideWhenAway', true)

  on('session.start', async ($, e, next) => {
    const started = await next(e)
    const quietly = (work: Promise<unknown>) => work.catch(() => undefined)

    glyphs = refreshGlyphs($).catch(() => undefined)
    await glyphs

    // Each part starts on its own, so one that fails holds no other back.
    // The choices made in the menu, before anything is drawn by them.
    await quietly(
      loadPrefs($).then(loaded => update($, prefs, () => loaded)),
    )
    await quietly(readTheme($))
    await quietly(startLook($))
    // The keyboard's own names for the shortcuts the guide and hints show.
    await quietly(getMachine($).then(machine => setKeyboard(machine.platform)))
    await quietly(startAttach($))
    await quietly(startMic($))
    await quietly(startUsage($))
    await quietly(startChime($))
    await quietly(startFont($))
    await quietly(startSkills($))
    await quietly(startGuide($))
    await quietly(startAgents($))

    // Said once, ever: Wispr Flow is here and the mic can use it.
    const isHinted = await quietly($.store.get('mic.hinted'))

    if (isHinted !== true && (await quietly(hasWisprFlow($))) === true) {
      await quietly($.store.set('mic.hinted', true))
      $.ui.toast('Wispr Flow found. Run /mic switch to dictate with it.')
    }

    // Said once, ever: who made this, and where to begin. It is a row of
    // its own in the conversation, drawn below; where nothing draws such a
    // row it is a toast, on one line, since a toast draws no line breaks.
    if ((await quietly($.store.get('welcomed'))) !== true) {
      await quietly($.store.set('welcomed', true))

      const placed = await $.ui
        .place({ id: WELCOME })
        .then(row => row.isPlaced)
        .catch(() => false)

      if (!placed) {
        $.ui.toast(welcomeLine(guideKeys(options)), { timeoutMs: 30_000 })
      }
    }

    return started
  })

  // Known so that Enter on one of the mod's commands can run it at once
  // while a turn is under way.
  on('turn.start', async ($, e, next) => {
    turnBegan(e.agentId)

    // An agent's own turn: the effort chosen for it in the pane is bound to
    // it before its first request.
    if (e.agentId !== undefined) {
      await agentTurnBegan($, e.agentId, e.text).catch(() => undefined)
    }

    // An agent a Stop held back starts now that the person's message is in:
    // a moment later, so it is no part of this turn's own start.
    if (e.agentId === undefined) {
      $.clock.after(1000, () => {
        void startHeld($).catch(() => undefined)
      })
    }

    return next(e)
  })

  // An agent started from the pane with an effort chosen thinks that hard:
  // each of its requests carries it. Every other request goes as it came.
  on('turn.step', async function* ($, e, next) {
    const effort =
      e.agentId === undefined
        ? undefined
        : await effortFor($, e.agentId).catch(() => undefined)

    return yield* next(effort === undefined ? e : { ...e, effort })
  })

  on('turn.complete', async ($, e, next) => {
    turnEnded(e.agentId)

    const done = await next(e)

    if (hasMeter) {
      await countTurn($, e.usage).catch(() => undefined)
    }

    // An agent's turn: its answer, kept for its tab in the agents pane.
    await agentTurnDone($, e.agentId, e.answer).catch(() => undefined)

    // Waited for, so the sound is not cut off as the hook ends.
    await chimeAfter($, options, e).catch(() => undefined)

    return done
  })

  registerLook(on)
  registerAttach(on, options)
  registerMic(on, options)
  registerUsage(on, options)
  registerChime(on, options)
  registerMenu(on, options)
  registerSetup(on, options)
  registerAgents(on, options)
  registerRules(on, options)
  registerFont(on)
  registerSkills(on, options)
  registerAsk(on, options)

  // The welcome: the thanks in green, the link in orange, then the quick
  // start, each key in the accent.
  on('ui.render', { component: 'Placed' }, async ($, e, next) => {
    if (e.props.plugin !== '1up' || e.props.id !== WELCOME) {
      return next(e)
    }

    const { Box, Link, Text } = $.ui.resolve(e)
    const rows = quickRows(guideKeys(options))
    const wide = Math.max(...rows.map(row => row[0].length))

    return (
      <Box flexDirection="column" marginTop={1} marginBottom={1}>
        <Box flexDirection="row" columnGap={1} flexWrap="wrap">
          <Text color={C.green}>{THANKS_WORDS}</Text>
          <Link href={AUTHOR_LINK}>
            <Text color={ACCENTS.orange.main}>{AUTHOR_LINK}</Text>
          </Link>
        </Box>
        <Box marginTop={1}>
          <Text bold>Quick start</Text>
        </Box>
        {rows.map(([what, does]) => (
          <Box flexDirection="row">
            <Text color={getAccent()}>{what.padEnd(wide + 2)}</Text>
            <Text>{does}</Text>
          </Box>
        ))}
      </Box>
    )
  })

  // The mascot, beside the working line. The line itself is Claude Code's
  // own, passed on untouched.
  on('ui.render', { component: 'Spinner' }, async ($, e, next) => {
    // Read while drawing, so the menu's switch takes it away at once.
    const { mascot: hasMascot } = await read($, prefs)

    if (e.surface !== 'terminal' || !hasMascot) {
      return next(e)
    }

    const { Box, Client } = $.ui.resolve(e)

    // Small where the terminal's font can draw it, else two rows of blocks.
    glyphs ??= refreshGlyphs($).catch(() => undefined)
    await glyphs

    const isSmall = hasFineGlyphs()

    // A blank row above, so the words before it do not sit on its head: a
    // row is four of the small mascot's pixels.
    return (
      <Box
        flexDirection="row"
        columnGap={1}
        alignItems="flex-end"
        marginTop={1}
      >
        <Client
          key="mascot"
          module="./client/mascot.tsx"
          props={{
            color: getAccent(),
            style: isSmall ? 'small' : 'blocks',
          }}
          width={6}
          height={isSmall ? 1 : 2}
        />
        {await next(e)}
      </Box>
    )
  })

  // The usage meter, at the right of the line under the prompt.
  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    if (e.surface !== 'terminal') {
      return next(e)
    }

    const { Box, Client, Text } = $.ui.resolve(e)
    // Read while drawing, so a change of focus draws the labels again.
    const focus = await $.state
      .get({ plugin: 'engine', key: 'focus' })
      .catch(() => undefined)

    // While another window has the focus the labels are hidden; the meter
    // stays, since what is left is worth a glance from anywhere.
    const isAway = hidesWhenAway && focus?.value === 'blurred'

    if (!hasMeter) {
      return isAway ? <Box /> : next(e)
    }

    const snapshot = await read($, usage)
    const rows = usageRows(snapshot)
    const names = Math.max(...rows.map(row => row.name.length))
    const values = Math.max(...rows.map(row => row.value.length))
    const tint = getButtonTint()

    // The meter's Box is a hover scope: while the pointer is on the meter, a
    // card over it spells every figure out. The card is placed, so showing
    // it moves nothing.
    return (
      <Box flexDirection="row" columnGap={2}>
        {isAway ? null : await next(e)}
        <Box key="usage">
          <Client
            key="meter"
            module="./client/meter.tsx"
            props={{
              sessionTokens: snapshot.sessionTokens,
              totalTokens: snapshot.totalTokens,
              fiveHour: snapshot.fiveHour?.percent ?? null,
              week: snapshot.week?.percent ?? null,
            }}
            width={meterWidth(
              snapshot.fiveHour !== null,
              snapshot.week !== null,
            )}
            height={1}
          />
          <Box
            position="absolute"
            bottom={1}
            right={0}
            display="none"
            hover={{ display: 'flex' }}
            flexDirection="column"
            backgroundColor={tint}
            paddingX={1}
          >
            {rows.map(row => (
              <Box flexDirection="row">
                <Text color="#6A9BCC" backgroundColor={tint}>
                  {row.name.padEnd(names + 2)}
                </Text>
                <Text backgroundColor={tint}>
                  {row.value.padEnd(values + 2)}
                </Text>
                <Text dimColor backgroundColor={tint}>
                  {row.note}
                </Text>
              </Box>
            ))}
            <Text dimColor backgroundColor={tint}>
              {USAGE_NOTE}
            </Text>
          </Box>
        </Box>
      </Box>
    )
  })
}
