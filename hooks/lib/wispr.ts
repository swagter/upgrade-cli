import type { EngineInterface } from 'claude-code'

import { getMachine, getPlaces, powershell, psQuote } from './os'

// Where Wispr Flow is on this machine, wherever it was installed: the usual
// folder is looked at first, being the quick answer, and then the system is
// asked. Null where it is not found.
let foundAt: string | undefined
// A miss is asked again after a while: it may be installed meanwhile.
let missedAt: number | undefined
const ASK_AGAIN_MS = 30_000

async function firstThere(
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

// The first line a command prints, where it ran well and that is a path
// that is there.
async function asked(
  $: EngineInterface,
  ran: Promise<{ exitCode: number; stdout: string }>,
): Promise<string | null> {
  const done = await ran.catch(() => undefined)
  const path = done?.stdout.split(/\r?\n/)[0]?.trim() ?? ''

  return path !== '' && (await $.fs.exists(path).catch(() => false)) ? path : null
}

async function search($: EngineInterface): Promise<string | null> {
  const { platform } = await getMachine($)
  const { home, local } = await getPlaces($)

  if (platform === 'windows') {
    return (
      (await firstThere($, [`${local}\\WisprFlow\\Wispr Flow.exe`])) ??
      asked(
        $,
        powershell(
          $,
          [
            // Running now; else the program its own link opens; else the
            // folders an installer may have chosen.
            "$running = Get-Process -Name 'Wispr Flow' -ErrorAction SilentlyContinue | Where-Object { $_.Path } | Select-Object -First 1",
            'if ($running) { $running.Path; exit }',
            "foreach ($hive in 'HKCU:', 'HKLM:') {",
            "  $command = (Get-ItemProperty -Path \"$hive\\Software\\Classes\\wispr-flow\\shell\\open\\command\" -ErrorAction SilentlyContinue).'(default)'",
            "  if ($command -match '^\"([^\"]+)\"' -and (Test-Path -LiteralPath $Matches[1])) { $Matches[1]; exit }",
            '}',
            "foreach ($root in $env:LOCALAPPDATA, (Join-Path $env:LOCALAPPDATA 'Programs'), $env:ProgramFiles, ${env:ProgramFiles(x86)}) {",
            '  if (-not $root) { continue }',
            "  foreach ($name in 'WisprFlow', 'Wispr Flow') {",
            "    $exe = Join-Path (Join-Path $root $name) 'Wispr Flow.exe'",
            '    if (Test-Path -LiteralPath $exe) { $exe; exit }',
            '  }',
            '}',
          ].join('\n'),
          20_000,
        ),
      )
    )
  }

  if (platform === 'mac') {
    return (
      (await firstThere($, [
        '/Applications/Wispr Flow.app',
        `${home}/Applications/Wispr Flow.app`,
      ])) ??
      // Spotlight knows an app kept anywhere else.
      asked(
        $,
        $.process.run(
          [
            'mdfind',
            'kMDItemContentType == "com.apple.application-bundle" && kMDItemFSName == "Wispr Flow.app"',
          ],
          { timeoutMs: 15_000 },
        ),
      )
    )
  }

  // Linux: whatever answers to its name on the path.
  return asked(
    $,
    $.process.run(
      ['sh', '-c', 'command -v wispr-flow || command -v wisprflow'],
      { timeoutMs: 10_000 },
    ),
  )
}

export async function findWispr($: EngineInterface): Promise<string | null> {
  if (foundAt !== undefined) {
    return foundAt
  }

  const now = await $.clock.now()

  if (missedAt !== undefined && now - missedAt < ASK_AGAIN_MS) {
    return null
  }

  const found = await search($).catch(() => null)

  if (found === null) {
    missedAt = now

    return null
  }

  foundAt = found
  missedAt = undefined

  return found
}

export type Launch = 'running' | 'started' | 'missing' | 'unknown'

// Makes sure Wispr Flow is running: started where it is not, and waited for
// until it is up. With `isShown` its window is brought up either way; without,
// it stays behind the terminal.
export async function launchWispr(
  $: EngineInterface,
  isShown = false,
): Promise<Launch> {
  const { platform } = await getMachine($)
  const app = await findWispr($)
  const said = (text: string): Launch =>
    text === 'running' || text === 'started' || text === 'missing'
      ? text
      : 'unknown'

  if (app === null) {
    return 'missing'
  }

  if (platform === 'windows') {
    // Started through the shell, so it is a program of the person's own and
    // not a child that ends with this call.
    const ran = await powershell(
      $,
      [
        `$exe = ${psQuote(app)}`,
        '$name = [System.IO.Path]::GetFileNameWithoutExtension($exe)',
        `$show = $${isShown ? 'true' : 'false'}`,
        '$isUp = @(Get-Process -Name $name -ErrorAction SilentlyContinue).Count -gt 0',
        "if ($isUp -and -not $show) { 'running'; exit }",
        'Start-Process -FilePath explorer.exe -ArgumentList (\'"\' + $exe + \'"\')',
        "if ($isUp) { 'running'; exit }",
        'for ($i = 0; $i -lt 60; $i++) {',
        '  Start-Sleep -Milliseconds 250',
        '  if (@(Get-Process -Name $name -ErrorAction SilentlyContinue).Count -gt 0) { break }',
        '}',
        '# Its shortcuts answer a little after its window is up.',
        'Start-Sleep -Seconds 3',
        "if (@(Get-Process -Name $name -ErrorAction SilentlyContinue).Count -gt 0) { 'started' } else { 'unknown' }",
      ].join('\n'),
      40_000,
    ).catch(() => undefined)

    return said(ran?.stdout.trim() ?? '')
  }

  if (platform === 'mac') {
    const ran = await $.process
      .run(
        [
          'sh',
          '-c',
          'if pgrep -f "$1/Contents/MacOS" >/dev/null; then up=1; else up=0; fi; if [ "$up" = 1 ] && [ "$2" != show ]; then echo running; exit; fi; if [ "$2" = show ]; then open "$1"; else open -g "$1"; fi || { echo unknown; exit; }; if [ "$up" = 1 ]; then echo running; else sleep 3; echo started; fi',
          'sh',
          app,
          isShown ? 'show' : 'quiet',
        ],
        { timeoutMs: 20_000 },
      )
      .catch(() => undefined)

    return said(ran?.stdout.trim() ?? '')
  }

  const ran = await $.process
    .run(
      [
        'sh',
        '-c',
        'if pgrep -f "$1" >/dev/null; then echo running; else (nohup "$1" >/dev/null 2>&1 &); sleep 3; echo started; fi',
        'sh',
        app,
      ],
      { timeoutMs: 20_000 },
    )
    .catch(() => undefined)

  return said(ran?.stdout.trim() ?? '')
}
