import type { EngineInterface } from 'claude-code'

import { C } from './format'

export type AccentName = 'orange' | 'blue' | 'purple'

export type CodeName = 'engine' | 'warm' | 'ocean' | 'violet'

// Each accent: the color itself, and the lighter one its shimmer lifts to.
export const ACCENTS: Record<AccentName, { main: string; soft: string }> = {
  orange: { main: '#D97757', soft: '#F4CFBB' },
  blue: { main: '#6A9BCC', soft: '#C6DBF0' },
  purple: { main: '#A08BD8', soft: '#DAD0F4' },
}

export type CodePalette = {
  keyword: string
  text: string
  number: string
  comment: string
  call: string
  type: string
}

// The colors a reply's code is drawn in; `engine` is Claude Code's own.
export const CODE_PALETTES: Record<Exclude<CodeName, 'engine'>, CodePalette> = {
  warm: {
    keyword: '#D97757',
    text: '#C9A26B',
    number: '#E0B050',
    comment: '#8A8378',
    call: '#E6C7A0',
    type: '#D4A27F',
  },
  ocean: {
    keyword: '#6A9BCC',
    text: '#7FC8A9',
    number: '#E0B050',
    comment: '#6F7C8A',
    call: '#8FD3E8',
    type: '#9DB8E8',
  },
  violet: {
    keyword: '#A08BD8',
    text: '#D89BC0',
    number: '#E0B050',
    comment: '#7C7790',
    call: '#B9A8F0',
    type: '#C7ABE4',
  },
}

export const isAccentName = (value: unknown): value is AccentName =>
  value === 'orange' || value === 'blue' || value === 'purple'

export const isCodeName = (value: unknown): value is CodeName =>
  value === 'engine' || value === 'warm' || value === 'ocean' || value === 'violet'

let tint: string = C.tintDark
let accent: AccentName = 'orange'

// The accent the person chose, for every panel and chip this mod draws.
export const getAccent = (): string => ACCENTS[accent].main

export const setAccent = (name: AccentName): void => {
  accent = name
}
let isLight = false

// The blue grey behind chips and option rows, a step above the background.
export const getTint = (): string => tint

export const isLightTheme = (): boolean => isLight

// The grey behind the two controls under the prompt.
export const getButtonTint = (): string => (isLight ? '#EAEAEA' : '#2C2C2C')

// Whether the small mascot and the fine picture previews are drawn: they
// use Unicode's block octants, which the terminal's font has to have. The
// person's `mascotStyle` option can say so outright; left on `auto`, it is
// what was found out about the terminal and its font.
let glyphMode = 'auto'
let isFine = false

export const hasFineGlyphs = (): boolean =>
  glyphMode === 'small' || (glyphMode !== 'blocks' && isFine)

export const setGlyphMode = (mode: string): void => {
  glyphMode = mode
}

export const setFineGlyphs = (isNow: boolean): void => {
  isFine = isNow
}

// The color of a control's symbol, which is also what the control turns to
// under the pointer, where the terminal swaps a button's two colors.
export const getButtonInk = (): string => (isLight ? '#3A3A3A' : '#D8D8D8')

// Whether a theme setting names a light look; a custom theme says by its base.
export const setBase = (base: string): void => {
  isLight = base.toLowerCase().includes('light')
  tint = isLight ? C.tintLight : C.tintDark
}

// Picks the tint that suits the person's theme, read as the session starts.
export async function readTheme($: EngineInterface): Promise<string> {
  const theme = await $.settings.read({ key: 'theme' }).catch(() => undefined)
  const name = typeof theme === 'string' ? theme : 'dark'

  if (!name.startsWith('custom:')) {
    setBase(name)
  }

  return name
}
