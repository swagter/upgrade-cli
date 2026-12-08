import type { CommandRunResult } from 'claude-code'
import { atom, read, update } from 'claude-code'
import type { EngineInterface, On } from 'claude-code'

import { C } from '../lib/format'
import { getAccent, getTint, setFineGlyphs } from '../lib/look'
import {
  baseName,
  fromBase64,
  getMachine,
  pickFiles,
  getPlaces,
  powershell,
  psQuote,
} from '../lib/os'

// The scan follows a state value only from the file that declares it, so
// each file that reads one declares it, the same way everywhere.
const fontUi = atom(
  { plugin: '1up', key: 'fontUi' } as const,
  { terminal: '', current: null, note: '', isBusy: false },
  { shape: 'font-1' },
)

const PANE = '1up-font'
const PREVIOUS_KEY = 'font.previous'

type Font = { family: string; by: string; look: string; files: string[] }

const GOOGLE = 'https://raw.githubusercontent.com/google/fonts/main/ofl'
const PAPER =
  'https://raw.githubusercontent.com/paper-design/paper-mono/main/fonts/ttf'

// Open-source monospaced fonts, each under the SIL Open Font License, with
// the files this installs for it.
const CATALOG: readonly Font[] = [
  {
    family: 'Geist Mono',
    by: 'Vercel',
    look: 'clean and modern',
    files: [`${GOOGLE}/geistmono/GeistMono%5Bwght%5D.ttf`],
  },
  {
    family: 'Paper Mono',
    by: 'Paper',
    look: 'soft and editorial',
    files: [`${PAPER}/PaperMono-Regular.ttf`, `${PAPER}/PaperMono-Bold.ttf`],
  },
  {
    family: 'JetBrains Mono',
    by: 'JetBrains',
    look: 'tall and readable',
    files: [`${GOOGLE}/jetbrainsmono/JetBrainsMono%5Bwght%5D.ttf`],
  },
  {
    family: 'IBM Plex Mono',
    by: 'IBM',
    look: 'engineered, with character',
    files: [
      `${GOOGLE}/ibmplexmono/IBMPlexMono-Regular.ttf`,
      `${GOOGLE}/ibmplexmono/IBMPlexMono-Bold.ttf`,
    ],
  },
  {
    family: 'Fira Code',
    by: 'Nikita Prokopov',
    look: 'ligatures for code',
    files: [`${GOOGLE}/firacode/FiraCode%5Bwght%5D.ttf`],
  },
  {
    family: 'Source Code Pro',
    by: 'Adobe',
    look: 'neutral classic',
    files: [`${GOOGLE}/sourcecodepro/SourceCodePro%5Bwght%5D.ttf`],
  },
  {
    family: 'DM Mono',
    by: 'Colophon',
    look: 'light and friendly',
    files: [`${GOOGLE}/dmmono/DMMono-Regular.ttf`],
  },
  {
    family: 'Space Mono',
    by: 'Colophon',
    look: 'retro-futurist',
    files: [
      `${GOOGLE}/spacemono/SpaceMono-Regular.ttf`,
      `${GOOGLE}/spacemono/SpaceMono-Bold.ttf`,
    ],
  },
  {
    family: 'Departure Mono',
    by: 'Helena Zhang',
    look: 'pixel, 8-bit',
    files: [
      'https://raw.githubusercontent.com/rektdeckard/departure-mono/main/public/assets/DepartureMono-Regular.otf',
    ],
  },
  {
    family: 'VT323',
    by: 'Peter Hull',
    look: 'old terminal, 8-bit',
    files: [`${GOOGLE}/vt323/VT323-Regular.ttf`],
  },
]

type TerminalId =
  | 'windows-terminal'
  | 'vscode'
  | 'ghostty'
  | 'kitty'
  | 'alacritty'
  | 'apple-terminal'
  | 'iterm'
  | 'warp'
  | 'unknown'

type Terminal = { id: TerminalId; label: string; settings: string | null }

// Strips comments and trailing commas, which a settings.json may hold, and
// parses what is left.
export const parseJsonc = (text: string): unknown => {
  let plain = ''
  let i = 0
  let isInString = false

  while (i < text.length) {
    const char = text[i] ?? ''
    const next = text[i + 1] ?? ''

    if (isInString) {
      plain += char

      if (char === '\\') {
        plain += next
        i += 2
        continue
      }

      isInString = char !== '"'
      i += 1
    } else if (char === '"') {
      isInString = true
      plain += char
      i += 1
    } else if (char === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i += 1
    } else if (char === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2)

      i = end < 0 ? text.length : end + 2
    } else if (char === ',') {
      // A comma with nothing after it but the closing bracket is dropped.
      const rest = text
        .slice(i + 1)
        .replace(/^(?:\s|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*/, '')

      if (!/^[}\]]/.test(rest)) plain += char
      i += 1
    } else {
      plain += char
      i += 1
    }
  }

  return JSON.parse(plain.replace(/^\uFEFF/, ''))
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

async function firstExisting(
  $: EngineInterface,
  paths: readonly string[],
): Promise<string | null> {
  for (const path of paths) {
    if (await $.fs.exists(path).catch(() => false)) {
      return path
    }
  }

  return null
}

// Which terminal this session runs in, and the settings file that holds its
// font. A terminal this does not know gets the font installed and no more.
async function detectTerminal($: EngineInterface): Promise<Terminal> {
  const { platform } = await getMachine($)
  const { local, roaming, config, xdg, sep } = await getPlaces($)
  const program = (await $.env.get('TERM_PROGRAM')) ?? ''

  if (program === 'vscode') {
    const askpass = ((await $.env.get('VSCODE_GIT_ASKPASS_NODE')) ?? '')
      .toLowerCase()
    const app = askpass.includes('cursor')
      ? 'Cursor'
      : askpass.includes('windsurf')
        ? 'Windsurf'
        : askpass.includes('insiders')
          ? 'Code - Insiders'
          : askpass.includes('codium')
            ? 'VSCodium'
            : 'Code'

    return {
      id: 'vscode',
      label: app === 'Code' ? 'VS Code terminal' : `${app} terminal`,
      settings: [config, app, 'User', 'settings.json'].join(sep),
    }
  }

  // Terminals whose font is set in their own settings window only.
  const byHand: Record<string, [TerminalId, string]> = {
    Apple_Terminal: ['apple-terminal', 'Terminal'],
    'iTerm.app': ['iterm', 'iTerm2'],
    WarpTerminal: ['warp', 'Warp'],
  }
  const named = byHand[program]

  if (named !== undefined) {
    return { id: named[0], label: named[1], settings: null }
  }

  if (program === 'ghostty') {
    return {
      id: 'ghostty',
      label: 'Ghostty',
      settings:
        (await firstExisting($, [
          `${xdg}/ghostty/config`,
          ...(platform === 'mac' ? [`${config}/com.mitchellh.ghostty/config`] : []),
        ])) ?? `${xdg}/ghostty/config`,
    }
  }

  if ((await $.env.get('KITTY_WINDOW_ID')) !== undefined) {
    return {
      id: 'kitty',
      label: 'kitty',
      // kitty reads the folder this variable names, where it is set.
      settings: `${(await $.env.get('KITTY_CONFIG_DIRECTORY')) ?? `${xdg}/kitty`}/kitty.conf`,
    }
  }

  if ((await $.env.get('ALACRITTY_WINDOW_ID')) !== undefined) {
    return {
      id: 'alacritty',
      label: 'Alacritty',
      settings:
        platform === 'windows'
          ? `${roaming}\\alacritty\\alacritty.toml`
          : `${xdg}/alacritty/alacritty.toml`,
    }
  }

  if (platform === 'windows') {
    const settings = await firstExisting($, [
      `${local}\\Packages\\Microsoft.WindowsTerminal_8wekyb3d8bbwe\\LocalState\\settings.json`,
      `${local}\\Packages\\Microsoft.WindowsTerminalPreview_8wekyb3d8bbwe\\LocalState\\settings.json`,
      `${local}\\Microsoft\\Windows Terminal\\settings.json`,
    ])
    const isInside = (await $.env.get('WT_SESSION')) !== undefined

    if (settings !== null) {
      return {
        id: 'windows-terminal',
        label: isInside ? 'Windows Terminal' : 'Windows Terminal (assumed)',
        settings,
      }
    }
  }

  return { id: 'unknown', label: 'this terminal', settings: null }
}

const lineSetting = (
  text: string,
  pattern: RegExp,
  line: string | null,
): string => {
  const kept = text
    .split('\n')
    .filter(one => !pattern.test(one))
    .join('\n')
    .replace(/\n+$/, '')

  return line === null ? `${kept}\n` : `${kept}\n${line}\n`
}

const firstFace = (face: string): string => face.split(',')[0]?.trim() ?? face

// Whether a Windows Terminal font setting leaves the block octants drawn
// well: no font named, which is its own Cascadia Mono, or a Cascadia first.
// Drawn from a fallback behind another font they do not fill that font's
// cell, and gaps show between the columns.
export const hasSymbols = (face: string | null): boolean =>
  face === null || /cascadia/i.test(firstFace(face))

// Finds out whether this terminal draws the block octants, and says so to
// everything that draws with them. Windows Terminal is judged by the font
// its settings name; kitty and Ghostty draw them on their own.
export async function refreshGlyphs($: EngineInterface): Promise<void> {
  const [kitty, ghostty] = await Promise.all([
    $.env.get('KITTY_WINDOW_ID').catch(() => undefined),
    $.env.get('GHOSTTY_RESOURCES_DIR').catch(() => undefined),
  ])

  if ([kitty, ghostty].some(value => value !== undefined && value !== '')) {
    setFineGlyphs(true)

    return
  }

  const terminal = await detectTerminal($)

  if (terminal.id !== 'windows-terminal' || terminal.settings === null) {
    setFineGlyphs(false)

    return
  }

  const text = await $.fs.read(terminal.settings).catch(() => '')
  const settings = parseJsonc(text === '' ? '{}' : text)
  const profiles = isRecord(settings) ? settings.profiles : undefined
  const defaults = isRecord(profiles) ? profiles.defaults : undefined
  const font = isRecord(defaults) ? defaults.font : undefined
  const face = isRecord(font) ? font.face : undefined

  setFineGlyphs(hasSymbols(typeof face === 'string' ? face : null))
}

// Reads the font a terminal's settings name, and writes another in its
// place; `null` takes the setting out, back to the terminal's own font.
const fontIn = (terminal: Terminal, text: string): string | null => {
  if (terminal.id === 'windows-terminal' || terminal.id === 'vscode') {
    const settings = parseJsonc(text === '' ? '{}' : text)

    if (!isRecord(settings)) {
      return null
    }

    if (terminal.id === 'vscode') {
      const value = settings['terminal.integrated.fontFamily']

      return typeof value === 'string' ? value : null
    }

    const profiles = settings.profiles
    const defaults = isRecord(profiles) ? profiles.defaults : undefined
    const font = isRecord(defaults) ? defaults.font : undefined
    const face = isRecord(font) ? font.face : undefined

    // The first of the list is the font; what follows are its fallbacks.
    return typeof face === 'string' ? firstFace(face) : null
  }

  const pattern =
    terminal.id === 'ghostty'
      ? /^\s*font-family\s*=\s*(.+?)\s*$/m
      : terminal.id === 'kitty'
        ? /^\s*font_family\s+(.+?)\s*$/m
        : /^\s*family\s*=\s*"(.+?)"\s*$/m

  return pattern.exec(text)?.[1] ?? null
}

const withFont = (
  terminal: Terminal,
  text: string,
  family: string | null,
): string => {
  if (terminal.id === 'windows-terminal' || terminal.id === 'vscode') {
    const parsed = parseJsonc(text === '' ? '{}' : text)
    const settings = isRecord(parsed) ? parsed : {}

    if (terminal.id === 'vscode') {
      const line = /^[ \t]*"terminal\.integrated\.fontFamily"[ \t]*:[ \t]*"(?:[^"\\\n]|\\.)*"[ \t]*,?[ \t]*\r?\n/m
      const without = text.replace(line, '')

      if (family === null) {
        return without
      }

      const open = without.indexOf('{')
      const entry = `\n    "terminal.integrated.fontFamily": ${JSON.stringify(`'${family}', monospace`)}`

      if (open < 0) {
        return `{${entry}\n}\n`
      }

      const isEmpty = Object.keys(settings).length === 0

      return `${without.slice(0, open + 1)}${entry}${isEmpty ? '\n' : ','}${without.slice(open + 1)}`
    }

    const profiles = Array.isArray(settings.profiles)
      ? { list: settings.profiles }
      : isRecord(settings.profiles)
        ? settings.profiles
        : {}
    const defaults: Record<string, unknown> = isRecord(profiles.defaults)
      ? profiles.defaults
      : {}
    const font: Record<string, unknown> = isRecord(defaults.font)
      ? defaults.font
      : {}

    if (family === null) {
      delete font.face
    } else {
      font.face = family
    }

    defaults.font = font
    profiles.defaults = defaults
    settings.profiles = profiles

    return `${JSON.stringify(settings, null, 4)}\n`
  }

  if (terminal.id === 'ghostty') {
    return lineSetting(
      text,
      /^\s*font-family\s*=/,
      family === null ? null : `font-family = ${family}`,
    )
  }

  if (terminal.id === 'kitty') {
    return lineSetting(
      text,
      /^\s*font_family\s/,
      family === null ? null : `font_family ${family}`,
    )
  }

  // Alacritty: the family line of the `[font.normal]` table.
  const hasTable = /^\[font\.normal\]\s*$/m.test(text)
  const line = family === null ? '' : `family = "${family}"`

  if (!hasTable) {
    return family === null
      ? text
      : `${text.replace(/\n+$/, '')}\n\n[font.normal]\n${line}\n`
  }

  const cleared = text.replace(
    /(^\[font\.normal\]\s*\n)(?:\s*family\s*=.*\n?)?/m,
    '$1',
  )

  return cleared.replace(/^\[font\.normal\]\s*\n/m, match => `${match}${line}\n`)
}

// Sets the terminal's font in its settings file, keeping a copy of the file
// as it stood before the first change, and remembers the font it replaced.
// Where a terminal this cannot set the font of keeps that setting.
const fontSetting = (terminal: Terminal): string =>
  terminal.id === 'apple-terminal'
    ? 'Terminal: Settings > Profiles > Font'
    : terminal.id === 'iterm'
      ? 'iTerm2: Settings > Profiles > Text'
      : terminal.id === 'warp'
        ? 'Warp: Settings > Appearance > Text'
        : `${terminal.label}'s own font setting`

async function applyFont(
  $: EngineInterface,
  terminal: Terminal,
  family: string | null,
): Promise<string> {
  if (terminal.settings === null) {
    return family === null
      ? 'Nothing to reset here.'
      : `Installed. Pick "${family}" in ${fontSetting(terminal)}.`
  }

  const path = terminal.settings
  const text = await $.fs.read(path).catch(() => '')
  const backup = `${path}.1up.bak`

  if (text !== '' && !(await $.fs.exists(backup).catch(() => false))) {
    await $.fs.write(backup, text)
  }

  if ((await $.store.get(PREVIOUS_KEY)) === undefined) {
    await $.store.set(PREVIOUS_KEY, { face: fontIn(terminal, text) })
  }

  await $.fs.write(path, withFont(terminal, text, family))
  // The new font may or may not have the block characters.
  await refreshGlyphs($).catch(() => undefined)

  const reload =
    terminal.id === 'ghostty'
      ? ' Reload its config to see it.'
      : terminal.id === 'kitty'
        ? ' Reload its config (ctrl+shift+f5) to see it.'
        : ''

  return family === null
    ? `${terminal.label} is back on its own font.${reload}`
    : `${terminal.label} now uses ${family}.${reload} If it does not show, restart the terminal.`
}

const safeName = (url: string): string =>
  decodeURIComponent(baseName(url)).replace(/[^A-Za-z0-9.-]+/g, '-')

// Installs font files for the current user, with no administrator rights.
async function installFiles(
  $: EngineInterface,
  files: readonly string[],
): Promise<boolean> {
  const { platform } = await getMachine($)

  if (platform === 'windows') {
    const ran = await powershell(
      $,
      [
        `$files = @(${files.map(psQuote).join(', ')})`,
        '$dir = Join-Path $env:LOCALAPPDATA "Microsoft\\Windows\\Fonts"',
        'New-Item -ItemType Directory -Force -Path $dir | Out-Null',
        `Add-Type -Namespace UpgradePack -Name Fonts -MemberDefinition '[DllImport("gdi32.dll", CharSet = CharSet.Unicode)] public static extern int AddFontResourceW(string file); [DllImport("user32.dll")] public static extern System.IntPtr SendMessageTimeoutW(System.IntPtr window, uint message, System.UIntPtr w, System.IntPtr l, uint flags, uint timeout, out System.UIntPtr result);'`,
        'foreach ($file in $files) {',
        '  $name = [System.IO.Path]::GetFileName($file)',
        '  $target = Join-Path $dir $name',
        '  Copy-Item -LiteralPath $file -Destination $target -Force',
        '  $kind = if ($name -like "*.otf") { "OpenType" } else { "TrueType" }',
        '  New-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Fonts" -Name "$([System.IO.Path]::GetFileNameWithoutExtension($name)) ($kind)" -Value $target -PropertyType String -Force | Out-Null',
        '  [UpgradePack.Fonts]::AddFontResourceW($target) | Out-Null',
        '}',
        '$result = [UIntPtr]::Zero',
        '[UpgradePack.Fonts]::SendMessageTimeoutW([IntPtr]0xffff, 0x1D, [UIntPtr]::Zero, [IntPtr]::Zero, 2, 1000, [ref]$result) | Out-Null',
      ].join('\n'),
      60_000,
    ).catch(() => undefined)

    return ran !== undefined && ran.exitCode === 0
  }

  const { fonts: dir } = await getPlaces($)

  for (const file of files) {
    await $.fs.copy(file, `${dir}/${baseName(file)}`)
  }

  if (platform === 'linux') {
    await $.process.run(['fc-cache', '-f'], { timeoutMs: 60_000 }).catch(() => undefined)
  }

  return true
}

// Whether the system's font list names a family, waiting up to `seconds`
// for it. A font just installed takes a moment to be listed, and a terminal
// told to use it sooner says it cannot find it. On Windows the list asked
// is DirectWrite's, the one Windows Terminal draws from; elsewhere a font
// is taken as there.
async function isFontListed(
  $: EngineInterface,
  family: string,
  seconds: number,
): Promise<boolean> {
  const { platform } = await getMachine($)

  if (platform !== 'windows') {
    return true
  }

  const ran = await powershell(
    $,
    [
      "Add-Type -TypeDefinition @'",
      'using System;',
      'using System.Runtime.InteropServices;',
      'namespace UpgradePack {',
      '  [ComImport, Guid("a84cee02-3eea-4eee-a827-87c1a02a0fcc"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
      '  public interface IFontCollection {',
      '    [PreserveSig] int GetFontFamilyCount();',
      '    [PreserveSig] int GetFontFamily(int index, out IntPtr family);',
      '    [PreserveSig] int FindFamilyName([MarshalAs(UnmanagedType.LPWStr)] string name, out int index, [MarshalAs(UnmanagedType.Bool)] out bool exists);',
      '  }',
      '  [ComImport, Guid("b859ee5a-d838-4b5b-a2e8-1adc7d93db48"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
      '  public interface IFactory {',
      '    [PreserveSig] int GetSystemFontCollection(out IFontCollection collection, [MarshalAs(UnmanagedType.Bool)] bool checkForUpdates);',
      '  }',
      '  public static class DirectWrite {',
      '    [DllImport("dwrite.dll")]',
      '    static extern int DWriteCreateFactory(int kind, ref Guid iid, out IFactory factory);',
      '    public static bool Lists(string family) {',
      '      Guid iid = new Guid("b859ee5a-d838-4b5b-a2e8-1adc7d93db48");',
      '      IFactory factory;',
      '      if (DWriteCreateFactory(0, ref iid, out factory) != 0) return false;',
      '      IFontCollection fonts;',
      '      if (factory.GetSystemFontCollection(out fonts, true) != 0) return false;',
      '      int index; bool exists;',
      '      return fonts.FindFamilyName(family, out index, out exists) == 0 && exists;',
      '    }',
      '  }',
      '}',
      "'@",
      `$family = ${psQuote(family)}`,
      `$tries = ${Math.max(1, Math.round(seconds * 4))}`,
      "$listed = 'no'",
      'for ($try = 0; $try -lt $tries; $try++) {',
      "  if ([UpgradePack.DirectWrite]::Lists($family)) { $listed = 'yes'; break }",
      '  Start-Sleep -Milliseconds 250',
      '}',
      '$listed',
    ].join('\n'),
    (seconds + 20) * 1000,
  ).catch(() => undefined)

  // Where the list could not be asked, the font is not held back.
  return ran === undefined || ran.exitCode !== 0 || ran.stdout.trim() !== 'no'
}

async function download(
  $: EngineInterface,
  font: Font,
): Promise<string[] | null> {
  const { claude, sep } = await getPlaces($)
  const dir = [claude, '1up', 'fonts'].join(sep)
  const saved: string[] = []

  // An empty file makes the folder, which curl then writes into.
  await $.fs.write(`${dir}${sep}.keep`, '')

  for (const url of font.files) {
    const target = `${dir}${sep}${safeName(url)}`
    const ran = await $.process
      .run(['curl', '-fsSL', '--max-time', '120', '-o', target, url], {
        timeoutMs: 130_000,
      })
      .catch(() => undefined)

    if (ran === undefined || ran.exitCode !== 0) {
      return null
    }

    saved.push(target)
  }

  return saved
}

async function bytesAt(
  $: EngineInterface,
  path: string,
  offset: number,
  length: number,
): Promise<Uint8Array> {
  return fromBase64((await $.fs.read(path, { as: 'bytes', offset, length })).base64)
}

const u16 = (bytes: Uint8Array, at: number): number =>
  ((bytes[at] ?? 0) << 8) | (bytes[at + 1] ?? 0)

const u32 = (bytes: Uint8Array, at: number): number =>
  u16(bytes, at) * 65_536 + u16(bytes, at + 2)

const tagAt = (bytes: Uint8Array, at: number): string =>
  String.fromCharCode(...bytes.slice(at, at + 4))

// Reads a font file's family name from its name table, the name a terminal
// takes for it; null where the file is no font this can read.
async function familyOf(
  $: EngineInterface,
  path: string,
): Promise<string | null> {
  const head = await bytesAt($, path, 0, 16)
  const start = tagAt(head, 0) === 'ttcf' ? u32(head, 12) : 0
  const tableCount = u16(await bytesAt($, path, start, 12), 4)
  const directory = await bytesAt($, path, start + 12, tableCount * 16)
  let nameAt = 0
  let nameLength = 0

  for (let i = 0; i < tableCount; i += 1) {
    if (tagAt(directory, i * 16) === 'name') {
      nameAt = u32(directory, i * 16 + 8)
      nameLength = u32(directory, i * 16 + 12)
    }
  }

  if (nameLength === 0) {
    return null
  }

  const table = await bytesAt($, path, nameAt, Math.min(nameLength, 262_144))
  const strings = u16(table, 4)
  let family: string | null = null
  let rank = 0

  for (let i = 0; i < u16(table, 2); i += 1) {
    const record = 6 + i * 12
    const platform = u16(table, record)
    const nameId = u16(table, record + 6)
    const from = strings + u16(table, record + 10)
    const raw = table.slice(from, from + u16(table, record + 8))
    // The typographic family beats the plain one, Windows' beats the Mac's.
    const score =
      (nameId === 16 ? 4 : nameId === 1 ? 2 : 0) + (platform === 3 ? 1 : 0)

    if (score >= 2 && score > rank) {
      let text = ''

      if (platform === 1) {
        text = String.fromCharCode(...raw)
      } else {
        for (let at = 0; at + 1 < raw.length; at += 2) {
          text += String.fromCharCode(u16(raw, at))
        }
      }

      family = text
      rank = score
    }
  }

  return family
}

function say($: EngineInterface, note: string, isBusy = false) {
  return update($, fontUi, state => ({ ...state, note, isBusy }))
}

async function useCatalogFont($: EngineInterface, font: Font) {
  await say($, `Downloading ${font.family}...`, true)

  const files = await download($, font)

  if (files === null) {
    return say($, `${font.family} could not be downloaded.`)
  }

  if (!(await installFiles($, files))) {
    return say($, `${font.family} could not be installed.`)
  }

  // The terminal is told only once the system lists the font.
  if (!(await isFontListed($, font.family, 20))) {
    return say(
      $,
      `${font.family} is installed, but Windows does not list it yet. Pick it again in a moment.`,
    )
  }

  const note = await applyFont($, await detectTerminal($), font.family)

  return update($, fontUi, state => ({
    ...state,
    current: font.family,
    note,
    isBusy: false,
  }))
}

async function useOwnFile($: EngineInterface) {
  const picked = await pickFiles($, 'Choose a font file', 'fonts')
  const [first] = picked

  if (first === undefined) {
    return say($, 'No font file chosen.')
  }

  const family = await familyOf($, first).catch(() => null)

  if (family === null) {
    return say($, `${baseName(first)} is not a font file this can read.`)
  }

  await say($, `Installing ${family}...`, true)

  if (!(await installFiles($, picked))) {
    return say($, `${family} could not be installed.`)
  }

  if (!(await isFontListed($, family, 20))) {
    return say(
      $,
      `${family} is installed, but Windows does not list it yet. Pick it again in a moment.`,
    )
  }

  const note = await applyFont($, await detectTerminal($), family)

  return update($, fontUi, state => ({
    ...state,
    current: family,
    note,
    isBusy: false,
  }))
}

async function useInstalled($: EngineInterface, typed: string) {
  const family = typed.trim()

  if (family === '') {
    return undefined
  }

  // A name the system does not list would leave the terminal on a font it
  // cannot find; one from the list above is fetched instead.
  if (!(await isFontListed($, family, 1))) {
    const known = CATALOG.find(
      one => one.family.toLowerCase() === family.toLowerCase(),
    )

    return known === undefined
      ? say($, `No font named "${family}" is installed on this machine.`)
      : useCatalogFont($, known)
  }

  const note = await applyFont($, await detectTerminal($), family)

  return update($, fontUi, state => ({ ...state, current: family, note }))
}

async function reset($: EngineInterface) {
  const previous = await $.store.get(PREVIOUS_KEY)
  const face =
    isRecord(previous) && typeof previous.face === 'string'
      ? previous.face
      : null
  const note = await applyFont($, await detectTerminal($), face)

  await $.store.delete(PREVIOUS_KEY)

  return update($, fontUi, state => ({ ...state, current: face, note }))
}

export async function startFont($: EngineInterface): Promise<void> {
  await $.command.register({
    name: 'font',
    description: 'Change the terminal font: open-source picks, or your own',
    argumentHint: '[font name | reset]',
    // Runs at once, also while Claude is working: it changes the terminal,
    // and nothing in it waits on the turn.
    immediate: true,
  })
}

// Opens the font picker, on the font the terminal has now.
export async function openFont($: EngineInterface): Promise<void> {
  const terminal = await detectTerminal($)
  const text = terminal.settings
    ? await $.fs.read(terminal.settings).catch(() => '')
    : ''
  const current = await Promise.resolve()
    .then(() => fontIn(terminal, text))
    .catch(() => null)

  await update($, fontUi, () => ({
    terminal: terminal.label,
    current,
    note: '',
    isBusy: false,
  }))
  await $.ui.open({
    id: PANE,
    title: 'Font',
    focus: true,
    closeOnEscape: true,
    rows: CATALOG.length + 9,
    columns: 52,
  })
}

// /font, run by the command or by Enter on it while a turn is under way.
export async function runFont(
  $: EngineInterface,
  typed: string,
): Promise<CommandRunResult> {
  const args = typed.trim()

  if (args === 'reset') {
    await reset($)

    return { text: (await read($, fontUi)).note, isTextDisplayOnly: true }
  }

  if (args !== '') {
    const font = CATALOG.find(
      one => one.family.toLowerCase() === args.toLowerCase(),
    )

    await (font === undefined ? useInstalled($, args) : useCatalogFont($, font))

    return { text: (await read($, fontUi)).note, isTextDisplayOnly: true }
  }

  await openFont($)

  return {}
}

export const registerFont = (on: On): void => {
  on('command.run', { command: 'font' }, ($, e) => runFont($, e.args))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Input, Text } = $.ui.resolve(e)
    const state = await read($, fontUi)
    const tint = getTint()
    const accent = getAccent()

    return (
      <Box flexDirection="column">
        <Box flexDirection="row" columnGap={1}>
          <Text color={C.ink} backgroundColor={accent}>
            {' ▚ FONT '}
          </Text>
          <Text dimColor>{state.terminal}</Text>
        </Box>
        <Text dimColor>
          {`now: ${state.current ?? "the terminal's own"}`}
        </Text>
        <Box flexDirection="column" marginTop={1}>
          {CATALOG.map(font => (
            <Box backgroundColor={tint} paddingX={1}>
              <Button
                key={`font:${font.family}`}
                plain
                onPress={() => useCatalogFont($, font)}
              >
                <Text color={font.family === state.current ? accent : C.blue}>
                  {font.family === state.current ? '■ ' : '▪ '}
                </Text>
                {font.family.padEnd(16)}
                <Text dimColor>{` ${font.by} · ${font.look}`}</Text>
              </Button>
            </Box>
          ))}
        </Box>
        <Box flexDirection="row" columnGap={2} marginTop={1}>
          <Button key="own" onPress={() => useOwnFile($)}>
            Use my own font file
          </Button>
          <Button key="reset" onPress={() => reset($)}>
            Reset
          </Button>
        </Box>
        <Input
          key="installed"
          label="Installed font:"
          placeholder="type its name, Enter to use"
          submitLabel="use"
          onSubmit={typed => {
            void useInstalled($, typed)
          }}
        />
        {state.note !== '' && (
          <Text color={state.isBusy ? C.blue : accent}>{state.note}</Text>
        )}
      </Box>
    )
  })
}
