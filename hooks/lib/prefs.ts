import type { EngineInterface } from 'claude-code'

// The choices a person makes in the menu, kept across sessions:
// - links: which pasted links show as short tags. Figma's, as installed.
// - chime: when a finished task sounds. Every task, as installed.
// - mascot: whether the pixel mascot stands beside the working line.
export type LinkMode = 'off' | 'figma' | 'all'
export type ChimeMode = 'off' | 'all' | 'long'
export type Prefs = { links: LinkMode; chime: ChimeMode; mascot: boolean }

const DEFAULT_PREFS: Prefs = { links: 'figma', chime: 'all', mascot: true }

const KEY = 'prefs'
// Where the choice for every link was kept before the others joined it.
const OLD_LINKS_KEY = 'links.all'

let prefs: Prefs = DEFAULT_PREFS

export const getPrefs = (): Prefs => prefs
export const isTaggingLinks = (): boolean => prefs.links !== 'off'
export const isShorteningAll = (): boolean => prefs.links === 'all'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

// The choices as stored, each one that is missing or misspelled as
// installed. `oldAll` is the older store's word on every link.
export const prefsFrom = (stored: unknown, oldAll: unknown): Prefs => {
  const kept = isRecord(stored) ? stored : {}
  const { links, chime, mascot } = kept

  return {
    links:
      links === 'off' || links === 'figma' || links === 'all'
        ? links
        : oldAll === true
          ? 'all'
          : DEFAULT_PREFS.links,
    chime:
      chime === 'off' || chime === 'all' || chime === 'long'
        ? chime
        : DEFAULT_PREFS.chime,
    mascot: typeof mascot === 'boolean' ? mascot : DEFAULT_PREFS.mascot,
  }
}

// Reads the choices as a session starts.
export async function loadPrefs($: EngineInterface): Promise<Prefs> {
  prefs = prefsFrom(
    await $.store.get(KEY).catch(() => undefined),
    await $.store.get(OLD_LINKS_KEY).catch(() => undefined),
  )

  return prefs
}

export async function setPrefs(
  $: EngineInterface,
  change: Partial<Prefs>,
): Promise<Prefs> {
  prefs = { ...prefs, ...change }
  await $.store.set(KEY, prefs)

  return prefs
}
