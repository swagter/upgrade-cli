import type { CommandRunResult } from 'claude-code'
import { atom, update } from 'claude-code'
import type { EngineInterface, On, PluginOptions } from 'claude-code'

import { textOption } from '../lib/format'
import { findWispr, launchWispr } from '../lib/wispr'
import { openSetup, setupTextHere } from './setup'
import {
  getMachine,
  getPlaces,
  listenForSpeech,
  openLink,
  startDictation,
  pressHotkey,
  pressKeys,
  speechStopFile,
} from '../lib/os'

type Provider = 'wispr' | 'builtin' | 'system'

const STORE_KEY = 'mic.provider'
const TOLD_KEY = 'mic.told'
const DEFAULTED_KEY = 'mic.defaulted'

const LABELS: Record<Provider, string> = {
  wispr: 'Wispr Flow',
  builtin: 'Claude Code voice',
  system: 'System dictation',
}

const isProvider = (value: unknown): value is Provider =>
  value === 'wispr' || value === 'builtin' || value === 'system'

// The service used where the person chose none: Claude Code's own voice,
// and the system's where this Claude Code has none.
export const defaultService = (found: readonly string[]): Provider =>
  found.includes('builtin') ? 'builtin' : 'system'

// Whether Claude Code's voice mode is on, and whether Space is held to talk,
// as its settings say: `voice` now, `voiceEnabled` in older versions.
export const voiceMode = (
  voice: unknown,
  legacy: unknown,
): { isOn: boolean; isHold: boolean } => {
  const set =
    typeof voice === 'object' && voice !== null
      ? (voice as { enabled?: unknown; mode?: unknown })
      : undefined

  return {
    isOn: set?.enabled === undefined ? legacy === true : set.enabled === true,
    isHold: set?.mode === undefined || set.mode === 'hold',
  }
}

// A service that would not start gives way to the system's until the mod
// loads again; the person's choice is left as it was.
let hasFallen = false

// Whether Wispr Flow is on this machine, wherever it was installed.
export async function hasWisprFlow($: EngineInterface): Promise<boolean> {
  return (await findWispr($)) !== null
}

export type WisprShortcuts = {
  handsFree: number[] | null
  pushToTalk: number[] | null
}

// The dictation shortcuts Wispr Flow is set to, from its settings file. It
// keeps them as the keys' codes joined by `+`, each naming what it does:
// `popo` is hands-free, pressed once to start and once to stop, and `ptt` is
// push-to-talk, held while speaking.
export const wisprShortcuts = (text: string): WisprShortcuts => {
  const found: WisprShortcuts = { handsFree: null, pushToTalk: null }
  let settings: unknown

  try {
    settings = JSON.parse(text)
  } catch {
    return found
  }

  const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
  const prefs = isRecord(settings) ? settings.prefs : undefined
  const user = isRecord(prefs) ? prefs.user : undefined
  const shortcuts = isRecord(user) ? user.shortcuts : undefined

  if (!isRecord(shortcuts)) {
    return found
  }

  for (const [keys, action] of Object.entries(shortcuts)) {
    const codes = keys.split('+').map(Number)

    if (codes.length === 0 || codes.some(code => !Number.isInteger(code))) {
      continue
    }

    if (action === 'popo') found.handsFree ??= codes
    if (action === 'ptt') found.pushToTalk ??= codes
  }

  return found
}

async function readWisprShortcuts($: EngineInterface): Promise<WisprShortcuts> {
  const { platform } = await getMachine($)

  // The codes are Windows' own, so they are read there only.
  if (platform !== 'windows') {
    return { handsFree: null, pushToTalk: null }
  }

  const { roaming } = await getPlaces($)
  const text = await $.fs
    .read(`${roaming}\\Wispr Flow\\config.json`)
    .catch(() => '')

  return wisprShortcuts(text)
}

async function hasBuiltinVoice($: EngineInterface): Promise<boolean> {
  const commands = await $.command.list().catch(() => [])

  return commands.some(
    command => command.name === 'voice' && command.source === 'builtin',
  )
}

// The services this machine can dictate with, Claude Code's own first.
async function available($: EngineInterface): Promise<Provider[]> {
  const found: Provider[] = []

  if (await hasBuiltinVoice($)) found.push('builtin')
  if (await hasWisprFlow($)) found.push('wispr')
  found.push('system')

  return found
}

// How to change the service later: said once, the first time the mic is used.
const SWITCH_HINT = 'Change it any time with /mic switch.'

async function choose($: EngineInterface): Promise<Provider | undefined> {
  const found = await available($)
  const [only] = found

  if (found.length === 1 && only !== undefined) {
    await $.store.set(STORE_KEY, only)

    return only
  }

  const question = found.includes('wispr')
    ? 'Wispr Flow is installed. Which service should the mic use?'
    : 'Which service should the mic use?'
  const answer = await $.ui
    .ask(
      question,
      found.map(provider => LABELS[provider]),
    )
    .catch(() => undefined)
  const picked = found.find(provider => LABELS[provider] === answer)

  if (picked !== undefined) {
    await $.store.set(STORE_KEY, picked)
  }

  return picked
}

// Wispr Flow's own links to start and end its hands-free dictation: what is
// left where no key could be pressed.
const WISPR_START = 'wispr-flow://start-hands-free'
const WISPR_STOP = 'wispr-flow://stop-hands-free'
// A dictation started this long ago has ended by itself, however it did.
const WISPR_LIMIT_MS = 10 * 60_000

// When the mic last started Wispr Flow's dictation, while it has not been
// told to stop: the next press of the mic then ends it.
let wisprSince: number | undefined

// The key presses that start and end Wispr Flow's hands-free dictation,
// from the shortcuts its settings name:
// - a hands-free shortcut of its own is pressed once, for either;
// - else the dictation shortcut, where a double tap starts hands-free and
//   one more press ends it.
export const wisprTaps = (
  shortcuts: WisprShortcuts,
  isStart: boolean,
): { keys: number[]; times: number } | undefined => {
  if (shortcuts.handsFree !== null) {
    return { keys: shortcuts.handsFree, times: 1 }
  }

  return shortcuts.pushToTalk === null
    ? undefined
    : { keys: shortcuts.pushToTalk, times: isStart ? 2 : 1 }
}

// Starts or ends Wispr Flow's hands-free dictation. Its settings are read
// at each press, so a shortcut changed there is the one pressed. Where they
// name none, the hotkey in this mod's options is pressed, and where that
// fails Wispr Flow's own link is opened. Answers whether it was told.
async function tellWispr(
  $: EngineInterface,
  options: PluginOptions,
  isStart: boolean,
): Promise<boolean> {
  const taps = wisprTaps(await readWisprShortcuts($), isStart)

  if (taps !== undefined && (await pressKeys($, taps.keys, taps.times))) {
    return true
  }

  const hotkey = textOption(options, 'wisprHotkey', 'ctrl+win+space').trim()

  if (taps === undefined && hotkey !== '' && (await pressHotkey($, hotkey))) {
    return true
  }

  return openLink($, isStart ? WISPR_START : WISPR_STOP, true)
}

// Starts a service. Answers what to tell the person: nothing where the
// service is under way and shows that itself.
async function start(
  $: EngineInterface,
  provider: Provider,
  options: PluginOptions,
): Promise<string> {
  const { platform } = await getMachine($)

  if (provider === 'builtin') {
    const { isOn, isHold } = voiceMode(
      await $.settings.read({ key: 'voice' }).catch(() => undefined),
      await $.settings.read({ key: 'voiceEnabled' }).catch(() => undefined),
    )

    // On already: the command is a switch, and would turn it off.
    if (isOn) {
      return isHold ? 'Voice is on: hold Space to talk.' : 'Voice is on.'
    }

    const ran = await $.command.run({ command: 'voice' })

    // Should the settings have been wrong and this turned it off, once more.
    if (/turned off/i.test(ran.text ?? '')) {
      await $.command.run({ command: 'voice' })
    }

    // The command says for itself that it is on, and how to talk.
    return ''
  }

  if (provider === 'wispr') {
    const now = await $.clock.now()

    // Under way: this press ends it, and Wispr Flow puts the text in.
    if (wisprSince !== undefined && now - wisprSince < WISPR_LIMIT_MS) {
      wisprSince = undefined
      await showListening($, '')

      return (await tellWispr($, options, false))
        ? ''
        : 'Wispr Flow could not be told to stop. End the dictation in Wispr Flow itself.'
    }

    // First the app itself: it is started when it is not running.
    if ((await launchWispr($)) === 'missing') {
      return 'Wispr Flow was not found on this machine. Run /mic setup, or /mic switch to pick another service.'
    }

    if (await tellWispr($, options, true)) {
      wisprSince = now
      await showListening($, 'ready')

      // Nothing to say: Wispr Flow shows that it listens.
      return ''
    }

    return 'Wispr Flow could not be started from here: no shortcut was found in its settings. Set one in Wispr Flow, then press the mic again.'
  }

  // The system's own: on Windows the mod listens itself, keeps what was
  // said as text and puts that into the prompt box.
  if (platform === 'windows') {
    return listenAndFill($)
  }

  if (platform === 'mac') {
    // Nothing to say where it started: the Mac shows that it listens.
    return (await startDictation($))
      ? ''
      : 'Press your dictation key to speak. For the mic to start it itself, allow your terminal under Privacy & Security > Accessibility.'
  }

  return 'No system dictation found here. Try /mic switch to pick another service.'
}

// True while a listening is under way; a press of the mic then ends it.
let isListening = false

// How the mic stands, where the mic buttons read it: '' at rest, `starting`
// while a recognizer warms up (what is said then is lost), `ready` once it
// hears.
export type MicState = '' | 'starting' | 'ready'

const listening = atom(
  { plugin: '1up', key: 'listening' } as const,
  '',
  { shape: 'listening-2' },
)

async function showListening(
  $: EngineInterface,
  state: MicState,
): Promise<void> {
  await update($, listening, () => state).catch(() => undefined)
}

// What of all that was heard is still to be placed, after the phrases
// placed while listening.
export const restOf = (all: string, placed: readonly string[]): string => {
  const sofar = placed.join(' ').replace(/\s+/g, ' ').trim()

  return sofar === ''
    ? all
    : all.startsWith(sofar)
      ? all.slice(sofar.length).trim()
      : ''
}

// What was said as it goes into the box: a blank ahead where it would
// otherwise run into the word before the caret.
export const spoken = (said: string, before: string): string =>
  before !== '' && !/\s$/.test(before) ? ` ${said}` : said

// Listens and places what is said with `put`, phrase by phrase as each is
// understood. A second call while it listens ends the listening. `onReady`
// runs once the recognizer hears. Answers only what went wrong.
async function listenThen(
  $: EngineInterface,
  put: (text: string) => Promise<boolean>,
  where: string,
  onReady: () => void,
): Promise<string> {
  if (isListening) {
    await $.fs.write(await speechStopFile($), 'stop').catch(() => undefined)

    return ''
  }

  isListening = true
  await showListening($, 'starting')

  const placed: string[] = []

  try {
    const heard = await listenForSpeech(
      $,
      60,
      async said => {
        if (await put(said)) {
          placed.push(said)
        }
      },
      () => {
        void showListening($, 'ready')
        onReady()
      },
    )

    if (heard === undefined) {
      return (await pressHotkey($, 'win+h'))
        ? 'Mic: could not listen by itself, so Windows voice typing was opened instead.'
        : 'Mic: no speech recognizer could be started on this machine.'
    }

    if (heard.text === '') {
      return 'Mic: heard nothing.'
    }

    // What the phrases placed so far do not cover: all of it where none was.
    const rest = restOf(heard.text, placed)

    if (rest !== '' && !(await put(rest))) {
      return `Mic: heard "${rest}" but ${where} could not take it.`
    }

    return ''
  } finally {
    isListening = false
    await showListening($, '')
  }
}

// The same into the prompt box, where the caret is.
async function listenAndFill($: EngineInterface): Promise<string> {
  return listenThen(
    $,
    async said => {
      const box = await $.prompt.read().catch(() => ({ text: '', cursor: 0 }))
      const filled = await $.prompt.fill({
        text: spoken(said, box.text.slice(0, box.cursor)),
        mode: 'insert',
      })

      return filled.isFilled
    },
    'the prompt',
    () => {
      $.ui.toast('Mic ready: speak. It ends when you pause, or press the mic again.')
    },
  )
}

// Dictation into a field of a pane. Claude Code's own voice writes into the
// prompt box alone, so here the other services do the work: Wispr Flow where
// it is the one chosen, else the system's. `focus` puts the keys in the
// field, for the services that type there; `put` places what the mod heard
// itself. Answers only what went wrong.
export async function dictateInto(
  $: EngineInterface,
  options: PluginOptions,
  focus: () => Promise<void>,
  put: (text: string) => Promise<boolean>,
  // Told how a mic that listens by itself stands: warming up, then ready.
  onStage: (stage: 'starting' | 'ready') => void,
): Promise<string> {
  const stored = await $.store.get(STORE_KEY).catch(() => undefined)
  const { platform } = await getMachine($)

  await focus()

  if (stored === 'wispr' && (await available($)).includes('wispr')) {
    return start($, 'wispr', options).catch(
      error => `Mic: ${LABELS.wispr} did not start${whyNot(error)}.`,
    )
  }

  if (platform === 'windows') {
    if (!isListening) {
      onStage('starting')
    }

    return listenThen($, put, 'the field', () => onStage('ready'))
  }

  if (platform === 'mac') {
    return (await startDictation($))
      ? ''
      : 'Press your dictation key to speak: the field has the keys.'
  }

  return 'No dictation that can type into this field was found here.'
}

// Why a service did not start, as far as the failure says: short, in brackets.
export const whyNot = (error: unknown): string => {
  const said = (error instanceof Error ? error.message : String(error ?? ''))
    .replace(/\s+/g, ' ')
    .trim()

  if (said === '') {
    return ''
  }

  return ` (${said.length <= 120 ? said : `${said.slice(0, 119)}…`})`
}

// Starts dictation with the service the person chose, and with Claude
// Code's own voice where they chose none. Nothing is asked.
export async function dictate(
  $: EngineInterface,
  options: PluginOptions,
): Promise<string> {
  const stored = await $.store.get(STORE_KEY).catch(() => undefined)
  const found = await available($)
  const provider: Provider = hasFallen
    ? 'system'
    : isProvider(stored) && found.includes(stored)
      ? stored
      : defaultService(found)

  // The first time the mic is used, a word on how to change the service.
  if ((await $.store.get(TOLD_KEY).catch(() => undefined)) !== true) {
    await $.store.set(TOLD_KEY, true).catch(() => undefined)
    $.ui.toast(
      found.length === 1
        ? `Mic: using ${LABELS[provider]}, the only dictation service found here.`
        : `Mic: using ${LABELS[provider]}. ${SWITCH_HINT}`,
    )
  }

  const said = await start($, provider, options).catch(async error => {
    const reason = whyNot(error)

    // A service that will not start gives way to the system's own, for as
    // long as the mod stays loaded.
    if (provider === 'system') {
      return `Mic: ${LABELS.system} did not start${reason}.`
    }

    hasFallen = true

    const fallback = await start($, 'system', options).catch(
      () => `${LABELS.system} did not start either.`,
    )

    return `Mic: ${LABELS[provider]} did not start${reason}. Using ${LABELS.system} for now. ${fallback}`
  })

  // A service under way shows that itself; only what went wrong is said.
  if (said !== '') {
    $.ui.toast(said)
  }

  return said
}

// The dictation services this machine has and the one in use, for the menu.
export async function micStatus($: EngineInterface): Promise<{
  services: { id: string; label: string }[]
  service: string | null
}> {
  const found = await available($)
  const stored = await $.store.get(STORE_KEY).catch(() => undefined)

  return {
    services: found.map(id => ({ id, label: LABELS[id] })),
    service:
      isProvider(stored) && found.includes(stored)
        ? stored
        : defaultService(found),
  }
}

// Sets the service by its id. Answers false for an id that names none.
export async function setMicService(
  $: EngineInterface,
  id: string,
): Promise<boolean> {
  if (!isProvider(id)) {
    return false
  }

  hasFallen = false
  await $.store.set(STORE_KEY, id)

  return true
}

export async function startMic($: EngineInterface): Promise<void> {
  await $.command.register({
    name: 'mic',
    description: 'Dictate into the prompt, or choose the dictation service',
    argumentHint: '[switch | setup | wispr | system | builtin]',
    immediate: true,
  })

  // Once: older versions kept a service nobody had chosen (the first one
  // found, or the system's after a failed start). That gives way to the
  // default; Wispr Flow, only ever chosen by the person, stays.
  if ((await $.store.get(DEFAULTED_KEY).catch(() => undefined)) !== true) {
    if ((await $.store.get(STORE_KEY).catch(() => undefined)) !== 'wispr') {
      await $.store.delete(STORE_KEY).catch(() => undefined)
    }

    await $.store.set(DEFAULTED_KEY, true).catch(() => undefined)
  }

  // No listening outlives a reload of the mod, so the mark is put back.
  wisprSince = undefined
  await showListening($, '')
}

// /mic, run by the command or by Enter on it while a turn is under way.
export async function runMic(
  $: EngineInterface,
  args: string,
  options: PluginOptions,
): Promise<CommandRunResult> {
  const wanted = args.trim().toLowerCase()

  // `/mic setup` shows how to get Wispr Flow going, a button to each step.
  if (wanted === 'setup') {
    return (await openSetup($).catch(() => false))
      ? {}
      : {
          text: await setupTextHere(
            $,
            textOption(options, 'micKey', 'alt+d').trim(),
          ),
          isTextDisplayOnly: true,
        }
  }

  // `/mic switch` picks the service again.
  if (wanted === 'switch') {
    const found = await available($)
    const before = await $.store.get(STORE_KEY).catch(() => undefined)

    if (found.length === 1) {
      return {
        text: `Mic: ${LABELS[found[0] ?? 'system']} is the only dictation service found on this machine.`,
        isTextDisplayOnly: true,
      }
    }

    await $.store.delete(STORE_KEY)
    const picked = await choose($)

    // Nothing picked: the service in use before stays.
    if (picked === undefined && isProvider(before)) {
      await $.store.set(STORE_KEY, before)
    }

    return {
      text:
        picked === undefined
          ? isProvider(before)
            ? `Mic: still using ${LABELS[before]}.`
            : 'Mic: no service chosen.'
          : `Mic: using ${LABELS[picked]}. ${SWITCH_HINT}`,
      isTextDisplayOnly: true,
    }
  }

  if (isProvider(wanted)) {
    const found = await available($)

    if (!found.includes(wanted)) {
      return {
        text: `Mic: ${LABELS[wanted]} is not available on this machine.`,
        isTextDisplayOnly: true,
      }
    }

    hasFallen = false
    await $.store.set(STORE_KEY, wanted)

    return {
      text: `Mic: using ${LABELS[wanted]}. ${SWITCH_HINT}`,
      isTextDisplayOnly: true,
    }
  }

  // Listening can take a minute, so the command starts it and answers at
  // once; what comes of it is said in a toast.
  void dictate($, options).catch(() => undefined)

  return {}
}

export const registerMic = (on: On, options: PluginOptions): void => {
  on('command.run', { command: 'mic' }, ($, e) => runMic($, e.args, options))
}
