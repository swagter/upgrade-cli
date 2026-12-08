import type {
  CommandRunResult,
  EngineInterface,
  PluginOptions,
} from 'claude-code'

import { numberOption } from '../lib/format'
import { runAgents } from './agents'
import { runChime } from './chime'
import { runFont } from './font'
import { guideKeys } from './guide'
import { runLook } from './look'
import { runGuide } from './menu'
import { runMic } from './mic'
import { runSkills } from './skills'
import { runUsage } from './usage'

// A slash command typed while Claude works waits in the queue until the turn
// ends. This mod's own are run at once instead: Enter on one of them, while
// a turn is under way, does the command's work and empties the box.

// Whether a turn of the main conversation is under way.
let isBusy = false

export const turnBegan = (agentId: string | undefined): void => {
  if (agentId === undefined) {
    isBusy = true
  }
}

export const turnEnded = (agentId: string | undefined): void => {
  if (agentId === undefined) {
    isBusy = false
  }
}

export const isTurnRunning = (): boolean => isBusy

// The band above the prompt is told whether a turn runs each time it is
// drawn. A mod that loads anew in the middle of a turn has heard no turn
// begin, so it learns it from there.
export const workingSeen = (isWorking: boolean): void => {
  isBusy = isWorking
}

const OURS: readonly string[] = [
  'agents',
  'agent-tabs',
  'attach',
  'chime',
  'font',
  'guide',
  'look',
  'mic',
  'shorten',
  'skill-manager',
  'usage-meter',
]

// The command a line of the prompt names, where it is one of this mod's.
export const typedCommand = (
  text: string,
): { name: string; args: string } | undefined => {
  const found = /^\/([a-z][a-z-]*)(?:\s+([\s\S]*))?$/.exec(text.trim())
  const name = found?.[1]

  return name !== undefined && OURS.includes(name)
    ? { name, args: (found?.[2] ?? '').trim() }
    : undefined
}

// Does a command's work. Undefined for a name served elsewhere.
export async function runInstant(
  $: EngineInterface,
  options: PluginOptions,
  name: string,
  args: string,
): Promise<CommandRunResult | undefined> {
  switch (name) {
    case 'agents':
    case 'agent-tabs':
      return runAgents($)
    case 'chime':
      return runChime($, numberOption(options, 'chimeMinutes', 5))
    case 'font':
      return runFont($, args)
    case 'guide':
      return runGuide($, args, guideKeys(options))
    case 'look':
      return runLook($, args)
    case 'mic':
      return runMic($, args, options)
    case 'skill-manager':
      return runSkills($, args, options)
    case 'usage-meter':
      return runUsage($)
    default:
      return undefined
  }
}
