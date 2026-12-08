import type { EngineInterface } from 'claude-code'

export type Platform = 'windows' | 'mac' | 'linux'

export type Machine = { platform: Platform; home: string; sep: '\\' | '/' }

let known: Machine | undefined

export async function getMachine($: EngineInterface): Promise<Machine> {
  if (known !== undefined) {
    return known
  }

  const { sysname } = await $.session.machine()
  const platform: Platform =
    sysname === 'Windows_NT' ? 'windows' : sysname === 'Darwin' ? 'mac' : 'linux'
  const home =
    (platform === 'windows'
      ? await $.env.get('USERPROFILE')
      : await $.env.get('HOME')) ?? ''

  known = { platform, home, sep: platform === 'windows' ? '\\' : '/' }

  return known
}

// The folders this machine keeps things in. Each is read from the machine's
// own environment, so nothing here assumes where a system, or the person,
// put them: a moved home, temporary folder or Claude Code folder is followed.
export type Places = {
  home: string
  sep: '\\' | '/'
  // Temporary files.
  temp: string
  // On Windows, the person's local and roaming application data.
  local: string
  roaming: string
  // Where applications keep their settings.
  config: string
  // The settings folder terminals share, on a Mac and on Linux alike.
  xdg: string
  // Where the person's own fonts are installed.
  fonts: string
  // Claude Code's own folder.
  claude: string
}

export type PlaceEnv = Partial<
  Record<
    | 'HOME'
    | 'USERPROFILE'
    | 'TEMP'
    | 'TMP'
    | 'TMPDIR'
    | 'LOCALAPPDATA'
    | 'APPDATA'
    | 'XDG_CONFIG_HOME'
    | 'XDG_DATA_HOME'
    | 'CLAUDE_CONFIG_DIR',
    string
  >
>

export const placesFrom = (platform: Platform, env: PlaceEnv): Places => {
  // A variable that is set, without the separator some end in.
  const set = (value: string | undefined): string | undefined =>
    value === undefined || value.trim() === ''
      ? undefined
      : value.replace(/[\\/]+$/, '') || value

  if (platform === 'windows') {
    const home = set(env.USERPROFILE) ?? ''
    const local = set(env.LOCALAPPDATA) ?? `${home}\\AppData\\Local`
    const roaming = set(env.APPDATA) ?? `${home}\\AppData\\Roaming`

    return {
      home,
      sep: '\\',
      temp: set(env.TEMP) ?? set(env.TMP) ?? `${local}\\Temp`,
      local,
      roaming,
      config: roaming,
      xdg: set(env.XDG_CONFIG_HOME) ?? `${home}\\.config`,
      fonts: `${local}\\Microsoft\\Windows\\Fonts`,
      claude: set(env.CLAUDE_CONFIG_DIR) ?? `${home}\\.claude`,
    }
  }

  const home = set(env.HOME) ?? ''
  const xdg = set(env.XDG_CONFIG_HOME) ?? `${home}/.config`
  const isMac = platform === 'mac'

  return {
    home,
    sep: '/',
    temp: set(env.TMPDIR) ?? '/tmp',
    local: '',
    roaming: '',
    config: isMac ? `${home}/Library/Application Support` : xdg,
    xdg,
    fonts: isMac
      ? `${home}/Library/Fonts`
      : `${set(env.XDG_DATA_HOME) ?? `${home}/.local/share`}/fonts`,
    claude: set(env.CLAUDE_CONFIG_DIR) ?? `${home}/.claude`,
  }
}

let places: Places | undefined

export async function getPlaces($: EngineInterface): Promise<Places> {
  if (places !== undefined) {
    return places
  }

  const { platform } = await getMachine($)

  places = placesFrom(platform, {
    HOME: await $.env.get('HOME'),
    USERPROFILE: await $.env.get('USERPROFILE'),
    TEMP: await $.env.get('TEMP'),
    TMP: await $.env.get('TMP'),
    TMPDIR: await $.env.get('TMPDIR'),
    LOCALAPPDATA: await $.env.get('LOCALAPPDATA'),
    APPDATA: await $.env.get('APPDATA'),
    XDG_CONFIG_HOME: await $.env.get('XDG_CONFIG_HOME'),
    XDG_DATA_HOME: await $.env.get('XDG_DATA_HOME'),
    CLAUDE_CONFIG_DIR: await $.env.get('CLAUDE_CONFIG_DIR'),
  })

  return places
}

export const baseName = (path: string): string => {
  const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))

  return path.slice(cut + 1)
}

export const dirName = (path: string): string => {
  const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))

  return cut <= 0 ? path : path.slice(0, cut)
}

// A path as people read it: the home folder as `~`, forward slashes.
export const friendly = (path: string, home: string): string => {
  const isUnderHome =
    home !== '' && path.toLowerCase().startsWith(home.toLowerCase())
  const shown = isUnderHome ? `~${path.slice(home.length)}` : path

  return shown.replaceAll('\\', '/')
}

const ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

const toBase64 = (bytes: Uint8Array): string => {
  let out = ''

  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0
    const b = bytes[i + 1] ?? 0
    const c = bytes[i + 2] ?? 0
    const chunk = (a << 16) | (b << 8) | c

    out += ALPHABET[(chunk >> 18) & 63] ?? ''
    out += ALPHABET[(chunk >> 12) & 63] ?? ''
    out += i + 1 < bytes.length ? (ALPHABET[(chunk >> 6) & 63] ?? '') : '='
    out += i + 2 < bytes.length ? (ALPHABET[chunk & 63] ?? '') : '='
  }

  return out
}

// A text handed over as base64 of its UTF-16 units, so that no line break
// or code page changes it, put back together with no decoder.
const fromUtf16 = (base64: string): string => {
  const bytes = fromBase64(base64)
  let text = ''

  for (let at = 0; at + 1 < bytes.length; at += 2) {
    text += String.fromCharCode((bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8))
  }

  return text
}

export const fromBase64 = (text: string): Uint8Array => {
  const clean = text.replace(/[^A-Za-z0-9+/]/g, '')
  const bytes = new Uint8Array(Math.floor((clean.length * 3) / 4))
  let at = 0

  for (let i = 0; i < clean.length; i += 4) {
    const chunk =
      (ALPHABET.indexOf(clean[i] ?? 'A') << 18) |
      (ALPHABET.indexOf(clean[i + 1] ?? 'A') << 12) |
      (ALPHABET.indexOf(clean[i + 2] ?? 'A') << 6) |
      ALPHABET.indexOf(clean[i + 3] ?? 'A')

    if (at < bytes.length) bytes[at++] = (chunk >> 16) & 255
    if (at < bytes.length) bytes[at++] = (chunk >> 8) & 255
    if (at < bytes.length) bytes[at++] = chunk & 255
  }

  return bytes
}

// A PowerShell single-quoted string holding `text` exactly.
export const psQuote = (text: string): string =>
  `'${text.replaceAll("'", "''")}'`

// A PowerShell script as its `-EncodedCommand` takes it: base64 of its
// UTF-16 units.
const encodedScript = (source: string): string => {
  const utf16 = new Uint8Array(source.length * 2)

  for (let i = 0; i < source.length; i += 1) {
    const unit = source.charCodeAt(i)

    utf16[i * 2] = unit & 255
    utf16[i * 2 + 1] = unit >> 8
  }

  return toBase64(utf16)
}

// Runs a PowerShell script handed over encoded, so no quote or newline in it
// is read by the command line.
export async function powershell(
  $: EngineInterface,
  script: string,
  timeoutMs = 30_000,
) {
  return $.process.run(
    [
      'powershell.exe',
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-STA',
      '-EncodedCommand',
      encodedScript(`$ProgressPreference = 'SilentlyContinue'\n${script}`),
    ],
    { timeoutMs },
  )
}

const lines = (text: string): string[] =>
  text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line !== '')

export type Heard = { text: string; engine: string }

// Where a file is left to end a listening under way.
export async function speechStopFile($: EngineInterface): Promise<string> {
  const { temp, sep } = await getPlaces($)

  return [temp, '1up', 'mic.stop'].join(sep)
}

// The complete rows of a file that is still being written: a last row with
// no line end yet is left for the next reading.
export const wholeRows = (text: string): string[] =>
  text
    .replace(/^\uFEFF/, '')
    .split('\n')
    .slice(0, -1)
    .map(row => row.replace(/\s+/g, ' ').trim())
    .filter(row => row !== '')

// Listens on the default microphone and answers what was said, as text.
// Windows' own recognizers do the work: the online one where the person has
// turned online speech recognition on, else the one that runs on the
// machine. It ends when the speaker pauses for a while, when the stop file
// appears, or after `seconds`. Undefined where no recognizer could be
// started.
//
// A recognizer takes a moment to start, and what is said before that is
// lost: `onReady` runs once it hears. `onPart` is handed each phrase as it
// is understood, so the words need not wait for the end.
export async function listenForSpeech(
  $: EngineInterface,
  seconds: number,
  onPart?: (said: string) => Promise<unknown>,
  onReady?: () => void,
): Promise<Heard | undefined> {
  const { platform } = await getMachine($)

  if (platform !== 'windows') {
    return undefined
  }

  const stop = await speechStopFile($)
  const ready = stop.replace(/mic\.stop$/, 'mic.ready')
  const heard = stop.replace(/mic\.stop$/, 'mic.heard')
  let isOver = false
  let isReady = false
  let told = 0

  // Looks, while the recognizer runs, at the two files it leaves word in.
  const follow = async (): Promise<void> => {
    while (!isOver) {
      await $.clock.sleep(250)

      if (!isReady && (await $.fs.stat(ready).catch(() => undefined)) !== undefined) {
        isReady = true
        onReady?.()
      }

      const rows = wholeRows(await $.fs.read(heard).catch(() => ''))

      while (!isOver && told < rows.length) {
        const row = rows[told] ?? ''

        told += 1
        await onPart?.(row)
      }
    }
  }

  void follow().catch(() => undefined)

  const ran = await powershell(
    $,
    [
      "$ErrorActionPreference = 'Stop'",
      `$stop = ${psQuote(stop)}`,
      `$ready = ${psQuote(ready)}`,
      `$heard = ${psQuote(heard)}`,
      '[void](New-Item -ItemType Directory -Force (Split-Path -Parent $stop))',
      'Remove-Item -LiteralPath $stop, $ready, $heard -Force -ErrorAction SilentlyContinue',
      // Each phrase is left in a file as it is understood; a failure to
      // write one loses nothing, since all of it is answered at the end.
      'function Add-Part($said) { try { Add-Content -LiteralPath $heard -Value $said -Encoding UTF8 } catch {} }',
      `$deadline = (Get-Date).AddSeconds(${Math.round(seconds)})`,
      '$parts = New-Object System.Collections.Generic.List[string]',
      "$engine = ''",
      'function Test-Done { (Test-Path -LiteralPath $stop) -or ((Get-Date) -ge $deadline) }',
      "$key = 'HKCU:\\Software\\Microsoft\\Speech_OneCore\\Settings\\OnlineSpeechPrivacy'",
      'if ((Get-ItemProperty $key -ErrorAction SilentlyContinue).HasAccepted -eq 1) {',
      '  try {',
      '    Add-Type -AssemblyName System.Runtime.WindowsRuntime',
      "    $asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1",
      '    [void][Windows.Media.SpeechRecognition.SpeechRecognizer, Windows.Media.SpeechRecognition, ContentType = WindowsRuntime]',
      '    $online = New-Object Windows.Media.SpeechRecognition.SpeechRecognizer',
      '    $ready = $asTask.MakeGenericMethod([Windows.Media.SpeechRecognition.SpeechRecognitionCompilationResult]).Invoke($null, @($online.CompileConstraintsAsync()))',
      '    [void]$ready.Wait(15000)',
      "    $engine = 'online'",
      "    Set-Content -LiteralPath $ready -Value 'online' -Encoding ASCII",
      '    $quiet = 0',
      '    while (-not (Test-Done)) {',
      '      $task = $asTask.MakeGenericMethod([Windows.Media.SpeechRecognition.SpeechRecognitionResult]).Invoke($null, @($online.RecognizeAsync()))',
      // Waited for in short steps, so a press of the mic ends it at once.
      '      while (-not $task.Wait(250)) { if (Test-Done) { break } }',
      '      if (-not $task.IsCompleted) { break }',
      '      $said = ([string]$task.Result.Text).Trim()',
      "      if ($said -ne '') { $parts.Add($said); Add-Part $said; $quiet = 0 } else { $quiet++; if ($parts.Count -gt 0 -or $quiet -ge 2) { break } }",
      '    }',
      '    $online.Dispose()',
      // Ended by the person with nothing said: no second recognizer starts.
      "  } catch { if ($parts.Count -eq 0 -and -not (Test-Done)) { $engine = '' } }",
      '}',
      "if ($engine -eq '') {",
      '  Add-Type -AssemblyName System.Speech',
      '  $desktop = New-Object System.Speech.Recognition.SpeechRecognitionEngine',
      '  $desktop.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))',
      '  $desktop.SetInputToDefaultAudioDevice()',
      "  $engine = 'desktop'",
      "  Set-Content -LiteralPath $ready -Value 'desktop' -Encoding ASCII",
      '  $quiet = 0',
      '  while (-not (Test-Done)) {',
      '    $result = $desktop.Recognize([TimeSpan]::FromSeconds(2))',
      "    $said = if ($null -eq $result) { '' } else { ([string]$result.Text).Trim() }",
      "    if ($said -ne '') { $parts.Add($said); Add-Part $said; $quiet = 0 } else { $quiet++; if ($parts.Count -gt 0 -or $quiet -ge 5) { break } }",
      '  }',
      '  $desktop.Dispose()',
      '}',
      'Remove-Item -LiteralPath $stop, $ready, $heard -Force -ErrorAction SilentlyContinue',
      '$engine',
      "[Convert]::ToBase64String([System.Text.Encoding]::Unicode.GetBytes(($parts -join ' ')))",
    ].join('\n'),
    (seconds + 45) * 1000,
  ).catch(() => undefined)

  isOver = true

  if (ran === undefined || ran.exitCode !== 0) {
    return undefined
  }

  const [engine = '', said = ''] = lines(ran.stdout)

  return { engine, text: fromUtf16(said).replace(/\s+/g, ' ').trim() }
}

export type Grabbed = { files: string[]; text: string }

// What one reading of the clipboard said: `files` and the paths under it,
// or `text` and its base64 under it. Anything else is an empty clipboard.
export const grabbed = (output: string): Grabbed => {
  const [kind = '', ...rest] = lines(output)

  if (kind === 'files') {
    return { files: rest, text: '' }
  }

  return {
    files: [],
    text:
      kind === 'text'
        ? fromUtf16(rest[0] ?? '').replace(/\r\n?/g, '\n')
        : '',
  }
}

// Reads the clipboard once, for a paste: a copied picture or copied files
// as files, else its text. One program is started for all of it, since the
// starting is what a paste waits on.
export async function grabClipboard(
  $: EngineInterface,
  stamp: string,
): Promise<Grabbed> {
  const { platform } = await getMachine($)

  if (platform !== 'windows') {
    const files = await clipboardFiles($, stamp)

    if (files.length > 0 || platform !== 'mac') {
      return { files, text: '' }
    }

    const pasted = await $.process
      .run(['pbpaste'], { timeoutMs: 10_000 })
      .catch(() => undefined)

    return {
      files,
      text:
        pasted === undefined || pasted.exitCode !== 0
          ? ''
          : pasted.stdout.replace(/\r\n?/g, '\n'),
    }
  }

  const ran = await powershell(
    $,
    [
      '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
      'Add-Type -AssemblyName System.Windows.Forms',
      '$clip = [System.Windows.Forms.Clipboard]',
      '$found = $false',
      'if ($clip::ContainsImage()) {',
      // Loaded only for a picture: a text paste does not wait on it.
      '  Add-Type -AssemblyName System.Drawing',
      '  $image = $clip::GetImage()',
      '  if ($null -ne $image) {',
      "    $dir = Join-Path ([System.IO.Path]::GetTempPath()) '1up'",
      '    [void](New-Item -ItemType Directory -Force $dir)',
      `    $path = Join-Path $dir ${psQuote(`pasted-${stamp}.png`)}`,
      '    $image.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)',
      "    'files'",
      '    $path',
      '    $found = $true',
      '  }',
      '}',
      'if (-not $found -and $clip::ContainsFileDropList()) {',
      "  'files'",
      '  $clip::GetFileDropList() | ForEach-Object { $_ }',
      '  $found = $true',
      '}',
      'if (-not $found -and $clip::ContainsText()) {',
      "  'text'",
      '  [Convert]::ToBase64String([System.Text.Encoding]::Unicode.GetBytes($clip::GetText()))',
      '}',
    ].join('\n'),
    15_000,
  )

  return grabbed(ran.stdout)
}

// Takes what the clipboard holds as files: a copied picture, saved as a PNG
// in the temporary folder, or the files copied in a file manager. None when
// it holds neither.
export async function clipboardFiles(
  $: EngineInterface,
  stamp: string,
): Promise<string[]> {
  const { platform } = await getMachine($)

  // Windows reads its clipboard in one go, files and text alike.
  if (platform === 'windows') {
    return (await grabClipboard($, stamp)).files
  }

  const { temp } = await getPlaces($)
  const path = `${temp}/1up-pasted-${stamp}.png`

  if (platform === 'mac') {
    const copied = await $.process
      .run(
        [
          'osascript',
          '-e',
          'try',
          '-e',
          'return POSIX path of (the clipboard as «class furl»)',
          '-e',
          'on error',
          '-e',
          'return ""',
          '-e',
          'end try',
        ],
        { timeoutMs: 15_000 },
      )
      .catch(() => undefined)
    const file = copied?.stdout.trim() ?? ''

    if (file.startsWith('/') && (await $.fs.exists(file).catch(() => false))) {
      return [file]
    }

    const ran = await $.process.run(
      [
        'osascript',
        '-e',
        'try',
        '-e',
        'set picture to the clipboard as «class PNGf»',
        '-e',
        `set target to open for access POSIX file ${JSON.stringify(path)} with write permission`,
        '-e',
        'write picture to target',
        '-e',
        'close access target',
        '-e',
        'return "ok"',
        '-e',
        'on error',
        '-e',
        'return ""',
        '-e',
        'end try',
      ],
      { timeoutMs: 15_000 },
    )

    return ran.stdout.includes('ok') ? [path] : []
  }

  const ran = await $.process.run(
    [
      'sh',
      '-c',
      'wl-paste --type image/png > "$1" 2>/dev/null || xclip -selection clipboard -t image/png -o > "$1" 2>/dev/null; test -s "$1" && echo ok',
      'sh',
      path,
    ],
    { timeoutMs: 15_000 },
  )

  return ran.stdout.includes('ok') ? [path] : []
}

// A picture as a small square grid of its pixels, cut to its middle: six hex
// digits a pixel, row after row. Null where it cannot be read. Windows
// draws it itself; a Mac has `sips` cut and shrink it; Linux has none.
export async function pixelGrid(
  $: EngineInterface,
  path: string,
  side: number,
): Promise<string | null> {
  const { platform } = await getMachine($)

  if (platform === 'mac') {
    const stamp = String(await $.clock.now()).replace(/\D/g, '')
    const made = await $.process
      .run(
        [
          'sh',
          '-c',
          'e=$(sips -g pixelWidth -g pixelHeight "$1" 2>/dev/null | awk "/pixel/ {print \\$2}" | sort -n | head -1); [ -n "$e" ] || exit 1; sips -s format bmp -c "$e" "$e" "$1" --out "$2" >/dev/null 2>&1 && sips -z "$3" "$3" "$2" >/dev/null 2>&1 && xxd -p "$2" | tr -d "' + '\\n' + '"; rm -f "$2"',
          'sh',
          path,
          `${(await getPlaces($)).temp}/1up-thumb-${stamp}.bmp`,
          String(side),
        ],
        { timeoutMs: 20_000 },
      )
      .catch(() => undefined)

    return made === undefined ? null : bmpGrid(made.stdout.trim(), side)
  }

  if (platform !== 'windows') {
    return null
  }

  const ran = await powershell(
    $,
    [
      'Add-Type -AssemblyName System.Drawing',
      `$source = [System.Drawing.Image]::FromFile(${psQuote(path)})`,
      `$grid = New-Object System.Drawing.Bitmap ${side}, ${side}`,
      '$draw = [System.Drawing.Graphics]::FromImage($grid)',
      '$draw.Clear([System.Drawing.Color]::FromArgb(20, 20, 19))',
      '$draw.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic',
      '$draw.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality',
      '$edge = [Math]::Min($source.Width, $source.Height)',
      '$from = New-Object System.Drawing.Rectangle ([int](($source.Width - $edge) / 2)), ([int](($source.Height - $edge) / 2)), $edge, $edge',
      `$to = New-Object System.Drawing.Rectangle 0, 0, ${side}, ${side}`,
      '$draw.DrawImage($source, $to, $from, [System.Drawing.GraphicsUnit]::Pixel)',
      '$text = New-Object System.Text.StringBuilder',
      `for ($y = 0; $y -lt ${side}; $y++) { for ($x = 0; $x -lt ${side}; $x++) { $c = $grid.GetPixel($x, $y); [void]$text.Append($c.R.ToString('x2') + $c.G.ToString('x2') + $c.B.ToString('x2')) } }`,
      '$draw.Dispose(); $source.Dispose()',
      '$text.ToString()',
    ].join('\n'),
    20_000,
  )
  const text = ran.stdout.trim()

  return /^[0-9a-f]+$/.test(text) && text.length === side * side * 6
    ? text
    : null
}

// A square BMP picture, given as hex, as the grid `pixelGrid` answers: top
// row first, six hex digits a pixel. See-through pixels are laid over the
// chip's dark ground. Null for anything but a 24- or 32-bit BMP of that side.
export const bmpGrid = (hex: string, side: number): string | null => {
  const at = (index: number): number =>
    Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16)
  const word = (index: number): number =>
    at(index) | (at(index + 1) << 8) | (at(index + 2) << 16) | (at(index + 3) << 24)

  if (!/^424d[0-9a-f]{104,}$/i.test(hex)) {
    return null
  }

  const start = word(10)
  const width = word(18)
  const tall = word(22)
  const bits = at(28) | (at(29) << 8)
  const step = bits / 8
  const row = Math.ceil((width * step) / 4) * 4

  if (
    width !== side ||
    Math.abs(tall) !== side ||
    (bits !== 24 && bits !== 32) ||
    hex.length / 2 < start + row * side
  ) {
    return null
  }

  const pixel = (x: number, y: number): number =>
    // A positive height means the last row comes first.
    start + (tall > 0 ? side - 1 - y : y) * row + x * step
  let isSeeThrough = false

  if (bits === 32) {
    for (let y = 0; y < side && !isSeeThrough; y++) {
      for (let x = 0; x < side; x++) {
        // An alpha byte that is never set means the picture has none.
        if (at(pixel(x, y) + 3) !== 0) {
          isSeeThrough = true
          break
        }
      }
    }
  }

  const ground = [19, 20, 20]
  let grid = ''

  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const from = pixel(x, y)
      const alpha = isSeeThrough ? at(from + 3) / 255 : 1

      // Stored blue, green, red.
      for (const channel of [2, 1, 0]) {
        const value = Math.round(
          at(from + channel) * alpha + (ground[channel] ?? 20) * (1 - alpha),
        )

        grid += value.toString(16).padStart(2, '0')
      }
    }
  }

  return grid
}

// Starts the Mac's own dictation in the app at the front, the terminal: its
// Edit menu's Start Dictation is pressed, as the person would. Answers false
// where that could not be done: another system, a system in a language whose
// menu is named otherwise, or a terminal not allowed to press menus.
export async function startDictation($: EngineInterface): Promise<boolean> {
  const { platform } = await getMachine($)

  if (platform !== 'mac') {
    return false
  }

  const ran = await $.process
    .run(
      [
        'osascript',
        '-e',
        'tell application "System Events" to tell (first application process whose frontmost is true)',
        '-e',
        'click (first menu item of menu 1 of menu bar item "Edit" of menu bar 1 whose name starts with "Start Dictation")',
        '-e',
        'end tell',
      ],
      { timeoutMs: 15_000 },
    )
    .catch(() => undefined)

  return ran !== undefined && ran.exitCode === 0
}

// Opens the system's own file picker and answers the files chosen; none when
// the person cancels or the system has no picker this can open.
export async function pickFiles(
  $: EngineInterface,
  title: string,
  kind: 'any' | 'fonts' = 'any',
): Promise<string[]> {
  const { platform } = await getMachine($)
  const tenMinutes = 600_000

  if (platform === 'windows') {
    const filter =
      kind === 'fonts'
        ? 'Fonts (*.ttf;*.otf;*.ttc)|*.ttf;*.otf;*.ttc'
        : 'All files (*.*)|*.*'
    const ran = await powershell(
      $,
      [
        '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
        'Add-Type -AssemblyName System.Windows.Forms',
        '$owner = New-Object System.Windows.Forms.Form',
        '$owner.TopMost = $true',
        '$dialog = New-Object System.Windows.Forms.OpenFileDialog',
        '$dialog.Multiselect = $true',
        `$dialog.Title = ${psQuote(title)}`,
        `$dialog.Filter = ${psQuote(filter)}`,
        'if ($dialog.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { $dialog.FileNames | ForEach-Object { $_ } }',
        '$owner.Dispose()',
      ].join('\n'),
      tenMinutes,
    )

    return lines(ran.stdout)
  }

  if (platform === 'mac') {
    const types = kind === 'fonts' ? ' of type {"ttf", "otf", "ttc"}' : ''
    const ran = await $.process
      .run(
        [
          'osascript',
          '-e',
          `set picked to choose file with prompt ${JSON.stringify(title)}${types} with multiple selections allowed`,
          '-e',
          'set out to ""',
          '-e',
          'repeat with one in picked',
          '-e',
          'set out to out & POSIX path of one & linefeed',
          '-e',
          'end repeat',
          '-e',
          'return out',
        ],
        { timeoutMs: tenMinutes },
      )
      .catch(() => undefined)

    return ran === undefined || ran.exitCode !== 0 ? [] : lines(ran.stdout)
  }

  const zenity = await $.process
    .run(
      [
        'zenity',
        '--file-selection',
        '--multiple',
        '--separator=\n',
        `--title=${title}`,
      ],
      { timeoutMs: tenMinutes },
    )
    .catch(() => undefined)

  if (zenity !== undefined) {
    return zenity.exitCode === 0 ? lines(zenity.stdout) : []
  }

  const kdialog = await $.process
    .run(
      [
        'kdialog',
        '--getopenfilename',
        '.',
        '--multiple',
        '--separate-output',
        '--title',
        title,
      ],
      { timeoutMs: tenMinutes },
    )
    .catch(() => undefined)

  return kdialog !== undefined && kdialog.exitCode === 0
    ? lines(kdialog.stdout)
    : []
}

const VIRTUAL_KEYS: Record<string, number> = {
  ctrl: 0x11,
  alt: 0x12,
  shift: 0x10,
  win: 0x5b,
  space: 0x20,
  enter: 0x0d,
  tab: 0x09,
}

const virtualKey = (name: string): number | undefined => {
  const named = VIRTUAL_KEYS[name]

  if (named !== undefined) {
    return named
  }

  if (/^[a-z0-9]$/.test(name)) {
    return name.toUpperCase().charCodeAt(0)
  }

  const fn = /^f([1-9]|1[0-9]|2[0-4])$/.exec(name)

  return fn === null ? undefined : 0x6f + Number(fn[1])
}

// The command that hands a link to the program registered for it, with no
// window of its own and no key pressed.
// `isQuiet` keeps the app that answers behind the terminal on a Mac, so
// what it then types lands in the prompt.
export const linkCommand = (
  platform: string,
  link: string,
  isQuiet = false,
): string[] =>
  platform === 'windows'
    ? ['rundll32.exe', 'url.dll,FileProtocolHandler', link]
    : platform === 'mac'
      ? ['open', ...(isQuiet ? ['-g'] : []), link]
      : ['xdg-open', link]

// Opens a link such as `app://do-this` in the app that answers to it.
// Answers false where it could not be handed over.
export async function openLink(
  $: EngineInterface,
  link: string,
  isQuiet = false,
): Promise<boolean> {
  const { platform } = await getMachine($)
  const ran = await $.process
    .run(linkCommand(platform, link, isQuiet), { timeoutMs: 10_000 })
    .catch(() => undefined)

  return ran !== undefined && ran.exitCode === 0
}

// Presses keys together on Windows, each given by its virtual-key code:
// every key down in order, then up in reverse; `times` over, a double tap
// being two. Answers false where it cannot.
export async function pressKeys(
  $: EngineInterface,
  keys: readonly number[],
  times = 1,
): Promise<boolean> {
  const { platform } = await getMachine($)

  if (platform !== 'windows' || keys.length === 0) {
    return false
  }

  const ran = await powershell(
    $,
    [
      `Add-Type -Namespace UpgradePack -Name Keys -MemberDefinition '[DllImport("user32.dll")] public static extern void keybd_event(byte key, byte scan, uint flags, System.UIntPtr extra);'`,
      `$down = @(${keys.join(', ')})`,
      `$up = @(${[...keys].reverse().join(', ')})`,
      `for ($tap = 0; $tap -lt ${Math.max(1, Math.round(times))}; $tap++) {`,
      '  if ($tap -gt 0) { Start-Sleep -Milliseconds 110 }',
      '  foreach ($key in $down) { [UpgradePack.Keys]::keybd_event($key, 0, 0, [UIntPtr]::Zero) }',
      '  Start-Sleep -Milliseconds 60',
      '  foreach ($key in $up) { [UpgradePack.Keys]::keybd_event($key, 0, 2, [UIntPtr]::Zero) }',
      '}',
    ].join('\n'),
  ).catch(() => undefined)

  return ran !== undefined && ran.exitCode === 0
}

// Presses a system hotkey such as `win+h` on Windows. Answers false where
// it cannot, a key it has no code for included.
export async function pressHotkey(
  $: EngineInterface,
  hotkey: string,
): Promise<boolean> {
  const keys = hotkey
    .toLowerCase()
    .split('+')
    .map(part => virtualKey(part.trim()))
  const known = keys.filter((key): key is number => key !== undefined)

  return known.length === keys.length && pressKeys($, known)
}

// Plays one of the mod's own sound files through whatever the system has.
// With `isLeftPlaying` the call answers as the sound starts and the sound
// plays on by itself, so a sound of some seconds holds nothing up.
export async function playSound(
  $: EngineInterface,
  asset: string,
  isLeftPlaying = false,
): Promise<boolean> {
  const { platform, sep } = await getMachine($)

  if (platform === 'mac') {
    return $.audio.play({ asset }).then(
      () => true,
      () => false,
    )
  }

  const file = `${$.plugin.root}${sep}${asset.replaceAll('/', sep)}`

  if (platform === 'windows') {
    const play = `(New-Object System.Media.SoundPlayer ${psQuote(file)}).PlaySync()`
    const ran = await powershell(
      $,
      // Left playing, it is a hidden program of its own that ends with the
      // sound.
      isLeftPlaying
        ? `Start-Process powershell.exe -WindowStyle Hidden -ArgumentList '-NoProfile', '-NonInteractive', '-EncodedCommand', '${encodedScript(play)}'`
        : play,
      15_000,
    ).catch(() => undefined)

    return ran !== undefined && ran.exitCode === 0
  }

  for (const player of ['paplay', 'pw-play', 'aplay']) {
    const ran = await $.process
      .run([player, file], { timeoutMs: 15_000 })
      .catch(() => undefined)

    if (ran !== undefined && ran.exitCode === 0) {
      return true
    }
  }

  return false
}
