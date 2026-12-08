import type { PluginOptions } from 'claude-code'

// The palette: Claude's orange, a calm blue for meters, and a blue grey that
// sits just above a dark terminal background for chips and option rows.
export const C = {
  claude: '#D97757',
  blue: '#6A9BCC',
  red: '#D0604F',
  green: '#4FBF67',
  yellow: '#F2C037',
  ink: '#141413',
  tintDark: '#2B3545',
  tintLight: '#E3E8EF',
} as const

// A text as one line, for a toast, which draws no line breaks: each break
// becomes a dot between what it parted, and runs of spaces become one.
export const oneLine = (text: string): string =>
  text
    .split(/\s*[\r\n]+\s*/)
    .map(part => part.replace(/[\t ]+/g, ' ').trim())
    .filter(part => part !== '')
    .join(' · ')

const LEVELS = '▁▂▃▄▅▆▇█'
const CIRCLES = '○◔◑◕●'

// A square that fills from the bottom: the token meter's glyph.
export const level = (percent: number): string => {
  const step = Math.round((Math.max(0, Math.min(100, percent)) / 100) * 7)

  return LEVELS[step] ?? '▁'
}

// A circle that fills by quarters: the cooldown's glyph.
export const circle = (percent: number): string => {
  const step = Math.round((Math.max(0, Math.min(100, percent)) / 100) * 4)

  return CIRCLES[step] ?? '○'
}

export const shortCount = (count: number): string => {
  if (count >= 1_000_000) {
    return `${(count / 1_000_000).toFixed(1)}M`
  }

  if (count >= 1000) {
    return `${(count / 1000).toFixed(count >= 100_000 ? 0 : 1)}k`
  }

  return String(Math.round(count))
}

export const fileSize = (bytes: number): string => {
  if (bytes >= 1_048_576) {
    return `${(bytes / 1_048_576).toFixed(1)} MB`
  }

  if (bytes >= 1024) {
    return `${Math.round(bytes / 1024)} KB`
  }

  return `${bytes} B`
}

// How long until `iso`, as `3h12m` or `8m`; empty once it has passed.
export const until = (iso: string | null, now: number): string => {
  if (iso === null) {
    return ''
  }

  const left = Date.parse(iso) - now

  if (!Number.isFinite(left) || left <= 0) {
    return ''
  }

  const minutes = Math.ceil(left / 60_000)
  const hours = Math.floor(minutes / 60)

  if (hours >= 24) {
    return `${Math.floor(hours / 24)}d${hours % 24}h`
  }

  return hours > 0
    ? `${hours}h${String(minutes % 60).padStart(2, '0')}m`
    : `${minutes}m`
}

export const numberOption = (
  options: PluginOptions,
  name: string,
  fallback: number,
): number => {
  const value = options[name]

  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : fallback
}

export const flagOption = (
  options: PluginOptions,
  name: string,
  fallback: boolean,
): boolean => {
  const value = options[name]

  return typeof value === 'boolean' ? value : fallback
}

export const textOption = (
  options: PluginOptions,
  name: string,
  fallback: string,
): string => {
  const value = options[name]

  return typeof value === 'string' ? value : fallback
}

export type Chord = { key: string; ctrl: boolean; shift: boolean; meta: boolean }

// The names a modifier goes by, on any keyboard: Alt is Option on a Mac,
// and a terminal sends either as "meta".
const MODIFIERS: Record<string, 'ctrl' | 'shift' | 'meta'> = {
  ctrl: 'ctrl',
  control: 'ctrl',
  ctl: 'ctrl',
  '^': 'ctrl',
  shift: 'shift',
  '⇧': 'shift',
  alt: 'meta',
  meta: 'meta',
  option: 'meta',
  opt: 'meta',
  '⌥': 'meta',
}

// A key's other spellings, as the terminal names it.
const KEYS: Record<string, string> = {
  enter: 'return',
  esc: 'escape',
  del: 'delete',
  spacebar: 'space',
}

// Reads `alt+a`, `option+a` or `ctrl+shift+g` into the key and the modifiers
// held. Undefined for a chord a terminal cannot hear: one with no key, or
// with a modifier it never passes on (Cmd, Win, Super), which would
// otherwise leave the bare key bound.
export const parseChord = (text: string): Chord | undefined => {
  const parts = text
    .toLowerCase()
    .split('+')
    .map(part => part.trim())
    .filter(part => part !== '')
  const key = parts.at(-1)
  const held = parts.slice(0, -1).map(part => MODIFIERS[part])

  if (
    key === undefined ||
    MODIFIERS[key] !== undefined ||
    held.includes(undefined)
  ) {
    return undefined
  }

  return {
    key: KEYS[key] ?? key,
    ctrl: held.includes('ctrl'),
    shift: held.includes('shift'),
    meta: held.includes('meta'),
  }
}

// A shortcut as a system's keyboard names it: the Alt of Windows and Linux
// is the Option key of a Mac, whichever way the setting spells it.
export const keyName = (text: string, isMac: boolean): string =>
  text
    .split('+')
    .map(part =>
      MODIFIERS[part.trim().toLowerCase()] === 'meta'
        ? isMac
          ? 'option'
          : 'alt'
        : part.trim(),
    )
    .join('+')

// Whether this machine is a Mac, known once the session has started.
let isMacHere = false

export const setKeyboard = (platform: string): void => {
  isMacHere = platform === 'mac'
}

// A shortcut as this machine's keyboard names it.
export const keyLabel = (text: string): string => keyName(text, isMacHere)

export const isChord = (
  pressed: { ctrl?: true; shift?: true; meta?: true },
  chord: Chord,
): boolean =>
  (pressed.ctrl === true) === chord.ctrl &&
  (pressed.meta === true) === chord.meta &&
  (pressed.shift === true) === chord.shift
