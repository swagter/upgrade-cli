import { atom, read, update } from 'claude-code'
import type { EngineInterface, On, PluginOptions } from 'claude-code'

import { C, keyName, textOption } from '../lib/format'
import { getAccent, getTint } from '../lib/look'
import { getMachine, openLink } from '../lib/os'
import { launchWispr } from '../lib/wispr'
import { NAME } from './guide'

// The setup guide: how to get Wispr Flow dictating into the prompt, one
// step after another, each with a button that opens what the step names.
// The steps for a Mac lead through the two permissions Wispr Flow needs.
const PANE = '1up-setup'

export type SetupSystem = 'mac' | 'windows'

export type SetupAction = 'wispr' | 'microphone' | 'accessibility' | 'use'

export type SetupStep = {
  title: string
  text: string
  action?: SetupAction
  label?: string
}

// Which system's steps are shown, and what the last press came to.
const setup = atom(
  { plugin: '1up', key: 'setup' } as const,
  { system: 'mac', note: '' },
  { shape: 'setup-1' },
)

// Where the mic keeps the service it uses; the same key as the mic's own.
const MIC_STORE_KEY = 'mic.provider'
const WISPR_SITE = 'https://wisprflow.ai'

export const setupSteps = (system: SetupSystem, micKey: string): SetupStep[] => {
  const press =
    micKey === ''
      ? 'press the mic button'
      : `press the mic button or ${keyName(micKey, system === 'mac')}`
  const get: SetupStep = {
    title: 'Get Wispr Flow',
    text: 'Install it from wisprflow.ai, open it once and sign in.',
    action: 'wispr',
    label: 'Open Wispr Flow',
  }
  const use: SetupStep = {
    title: 'Make it the mic',
    text: `Tell ${NAME} to dictate with Wispr Flow.`,
    action: 'use',
    label: 'Use Wispr Flow',
  }
  const talk: SetupStep = {
    title: 'Talk',
    text: `Close this, then ${press}. Press it again to stop: your words land in the input.`,
  }

  if (system === 'windows') {
    return [
      get,
      {
        title: 'Allow the microphone',
        text: 'Settings > Privacy & security > Microphone: let desktop apps use it.',
        action: 'microphone',
        label: 'Open Microphone settings',
      },
      {
        title: 'Keep a shortcut set',
        text: "In Wispr Flow's own settings, leave a dictation shortcut set. The mic presses it for you: twice to start, once to stop.",
      },
      use,
      talk,
    ]
  }

  return [
    get,
    {
      title: 'Allow the microphone',
      text: 'System Settings > Privacy & Security > Microphone: turn on Wispr Flow.',
      action: 'microphone',
      label: 'Open Microphone settings',
    },
    {
      title: 'Allow Accessibility',
      text: 'System Settings > Privacy & Security > Accessibility: turn on Wispr Flow. This is what lets it type your words into the terminal.',
      action: 'accessibility',
      label: 'Open Accessibility settings',
    },
    use,
    talk,
    {
      title: 'The Option key',
      text: 'Shortcuts written alt+ are the Option key. In Terminal turn on Settings > Profiles > Keyboard > Use Option as Meta key; in iTerm2 set the Left Option key to Esc+.',
    },
  ]
}

// The link that opens the settings page a step names, where there is one.
export const setupLink = (
  system: SetupSystem,
  action: SetupAction,
): string | undefined =>
  system === 'mac'
    ? action === 'microphone'
      ? 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone'
      : action === 'accessibility'
        ? 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'
        : undefined
    : action === 'microphone'
      ? 'ms-settings:privacy-microphone'
      : undefined

// The same steps as lines of text, for where no pane can be drawn.
export const setupText = (system: SetupSystem, micKey: string): string =>
  [
    `${NAME} · Wispr Flow on ${system === 'mac' ? 'macOS' : 'Windows'}`,
    ...setupSteps(system, micKey).map(
      (step, index) => `${index + 1}. ${step.title}: ${step.text}`,
    ),
  ].join('\n')

async function systemHere($: EngineInterface): Promise<SetupSystem | undefined> {
  const { platform } = await getMachine($)

  return platform === 'mac' ? 'mac' : platform === 'windows' ? 'windows' : undefined
}

// Opens Wispr Flow, wherever it is installed, or its site where it is not.
async function openWispr($: EngineInterface): Promise<string> {
  if ((await launchWispr($, true)) !== 'missing') {
    return 'Wispr Flow opened.'
  }

  return (await openLink($, WISPR_SITE))
    ? 'Wispr Flow was not found here, so its site was opened.'
    : `Wispr Flow was not found here. Get it from ${WISPR_SITE}.`
}

// Does what a step's button says. Answers what to tell the person.
async function act(
  $: EngineInterface,
  action: SetupAction,
  shown: SetupSystem,
): Promise<string> {
  if (action === 'use') {
    await $.store.set(MIC_STORE_KEY, 'wispr')

    return 'Mic: using Wispr Flow.'
  }

  // The steps of the other system can be read here, not pressed.
  if ((await systemHere($)) !== shown) {
    return `That button works on ${shown === 'mac' ? 'a Mac' : 'Windows'}. Here its steps are for reading.`
  }

  if (action === 'wispr') {
    return openWispr($)
  }

  const link = setupLink(shown, action)

  return link !== undefined && (await openLink($, link))
    ? 'Settings opened. Turn on Wispr Flow there, then come back.'
    : 'The settings could not be opened from here. Open them by hand, as the step says.'
}

// Opens the guide on this machine's own steps. Answers whether a surface
// drew it.
export async function openSetup($: EngineInterface): Promise<boolean> {
  const system = (await systemHere($)) ?? 'windows'

  await update($, setup, () => ({ system, note: '' }))

  const opened = await $.ui.open({
    id: PANE,
    title: `${NAME} · Wispr Flow setup`,
    focus: true,
    closeOnEscape: true,
    placement: 'full',
    columns: 100,
    rows: 34,
  })

  return opened.isPlaced
}

// The steps as text, for this machine.
export async function setupTextHere(
  $: EngineInterface,
  micKey: string,
): Promise<string> {
  return setupText((await systemHere($)) ?? 'windows', micKey)
}

export const registerSetup = (on: On, options: PluginOptions): void => {
  const micKey = textOption(options, 'micKey', 'alt+d').trim()

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const state = await read($, setup)
    const shown: SetupSystem = state.system === 'windows' ? 'windows' : 'mac'
    const accent = getAccent()
    const tint = getTint()
    // A press has ten seconds; the work goes on behind it.
    const press = (work: () => Promise<unknown>) => () => {
      void work().catch(() => undefined)
    }

    const system = (id: SetupSystem, label: string) => (
      <Button
        key={`system:${id}`}
        plain
        onPress={press(() => update($, setup, () => ({ system: id, note: '' })))}
      >
        <Text color={shown === id ? accent : C.blue}>
          {shown === id ? '■ ' : '▪ '}
        </Text>
        <Text bold={shown === id} dimColor={shown !== id}>
          {label}
        </Text>
      </Button>
    )

    const button = (action: SetupAction, label: string) => (
      <Button
        key={`step:${action}`}
        plain
        onPress={press(async () => {
          const note = await act($, action, shown)

          await update($, setup, before => ({ ...before, note }))
        })}
      >
        <Text color={accent} backgroundColor={tint}>
          {` ${label} `}
        </Text>
      </Button>
    )

    return (
      <Box flexDirection="column" paddingX={1}>
        <Box flexDirection="row" columnGap={1}>
          <Text color={C.ink} backgroundColor={accent} bold>
            {` ▚ ${NAME} `}
          </Text>
          <Text dimColor>dictate with Wispr Flow, step by step</Text>
        </Box>
        <Box flexDirection="row" columnGap={3} marginTop={1}>
          <Text color={accent} bold>
            ■ STEPS FOR
          </Text>
          {system('mac', 'macOS')}
          {system('windows', 'Windows')}
        </Box>
        <Text dimColor>Tab moves · Enter presses · arrows scroll · Esc closes</Text>
        {setupSteps(shown, micKey).map((step, index) => (
          <Box flexDirection="column" marginTop={1}>
            <Box flexDirection="row" columnGap={1}>
              <Text color={C.ink} backgroundColor={accent} bold>
                {` ${index + 1} `}
              </Text>
              <Text bold>{step.title}</Text>
            </Box>
            <Box paddingLeft={4}>
              <Text dimColor>{step.text}</Text>
            </Box>
            {step.action !== undefined && (
              <Box paddingLeft={4}>
                {button(step.action, step.label ?? step.title)}
              </Box>
            )}
          </Box>
        ))}
        <Box marginTop={1}>
          <Text color={accent}>{state.note}</Text>
        </Box>
      </Box>
    )
  })
}
