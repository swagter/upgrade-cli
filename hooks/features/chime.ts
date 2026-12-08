import type { CommandRunResult } from 'claude-code'
import type { EngineInterface, On, PluginOptions } from 'claude-code'

import { numberOption } from '../lib/format'
import { playSound } from '../lib/os'
import { getPrefs } from '../lib/prefs'
import type { ChimeMode } from '../lib/prefs'

const DING = 'sounds/ding.wav'

export async function startChime($: EngineInterface): Promise<void> {
  await $.command.register({
    name: 'chime',
    description: 'Play the chime that marks a finished long task',
    immediate: true,
  })
}

// Plays the chime now. Answers whether it could.
export async function playChime($: EngineInterface): Promise<boolean> {
  return playSound($, DING)
}

// A reply that took less than this is no task, and gets no chime.
const SHORT_MS = 20_000

// Whether a finished turn sounds the chime: the main conversation's own,
// not stopped, and long enough for the choice made in the menu.
export const shouldChime = (
  mode: ChimeMode,
  minutes: number,
  turn: { durationMs: number; isAborted: boolean; agentId?: string },
): boolean =>
  mode !== 'off' &&
  turn.agentId === undefined &&
  !turn.isAborted &&
  turn.durationMs >= (mode === 'long' ? minutes * 60_000 : SHORT_MS)

// Sounds the chime for a finished turn, where the choice in the menu has it.
export async function chimeAfter(
  $: EngineInterface,
  options: PluginOptions,
  turn: { durationMs: number; isAborted: boolean; agentId?: string },
): Promise<void> {
  const minutes = numberOption(options, 'chimeMinutes', 5)

  // Left playing: the chime rings for three seconds, and the turn's end
  // waits only for it to start.
  if (shouldChime(getPrefs().chime, minutes, turn)) {
    await playSound($, DING, true)
  }
}

// /chime, run by the command or by Enter on it while a turn is under way.
export async function runChime(
  $: EngineInterface,
  minutes: number,
): Promise<CommandRunResult> {
  return {
    text: (await playSound($, DING))
      ? `Chime played. Choose when it sounds in the menu (/guide): every task, tasks of ${minutes} minutes or more, or never.`
      : 'The chime could not play on this machine.',
    isTextDisplayOnly: true,
  }
}

export const registerChime = (on: On, options: PluginOptions): void => {
  const minutes = numberOption(options, 'chimeMinutes', 5)

  on('command.run', { command: 'chime' }, ($) => runChime($, minutes))
}
