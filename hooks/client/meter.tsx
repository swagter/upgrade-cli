import type { ClientModule } from 'claude-code'

export type MeterProps = {
  sessionTokens: number
  totalTokens: number
  fiveHour: number | null
  week: number | null
}

const BLUE = '#6A9BCC'
const AMBER = '#E0A84A'
const RED = '#E0604F'
// The same three, dimmed: the part of a bar that is still left.
const TRACKS: Record<string, string> = {
  [BLUE]: '#2B4057',
  [AMBER]: '#5E4620',
  [RED]: '#5E2A22',
}
const ROTATE_MS = 5000

// Cells in a bar, and the glyphs that fill a cell from its left by eighths.
export const BAR = 4
const EIGHTHS = ' ▏▎▍▌▋▊▉'
// The room the token count's words take, the longest being `session 999.9M`,
// and the room of a share, the longest being `100%`.
const COUNT = 14
const SHARE = 4

// The color of a bar, by how much of its allowance is used: blue with room
// to spare, amber with under a third left, red with under a tenth.
export const markColor = (percentUsed: number | null): string =>
  percentUsed === null || percentUsed < 70
    ? BLUE
    : percentUsed < 90
      ? AMBER
      : RED

// The filled part of a bar as text, the bar's width in all: whole cells and
// one cell filled in part. Anything used at all shows as a sliver at least.
export const barFill = (percentUsed: number): string => {
  const part = Math.max(0, Math.min(100, percentUsed)) / 100
  const eighths = part > 0 ? Math.max(1, Math.round(part * BAR * 8)) : 0
  const whole = Math.floor(eighths / 8)
  const rest = EIGHTHS[eighths % 8] ?? ' '

  return `${'█'.repeat(whole)}${whole < BAR ? rest : ''}`.padEnd(BAR)
}

// A token count as a person says it: `812`, `48.2k`, `1.3M`.
export const tokenCount = (count: number): string => {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`
  if (count >= 100_000) return `${Math.round(count / 1000)}k`
  if (count >= 1000) return `${(count / 1000).toFixed(1)}k`

  return String(Math.round(count))
}

// Which of the two counts is up: it follows the clock, so a meter drawn
// afresh, as when the window loses the focus, goes on where it was.
const turnNow = (): number => Math.floor(Date.now() / ROTATE_MS)

// The words of the token count. A session with nothing counted yet has only
// the total to show.
export const countText = (props: MeterProps, turn: number): string =>
  props.sessionTokens > 0 && turn % 2 === 0
    ? `session ${tokenCount(props.sessionTokens)}`
    : `total ${tokenCount(props.totalTokens)}`

// The usage meter. First the tokens spent, as a number, turning between
// this session's and the total over every session. Then a bar for each
// limit the account has, the five-hour window and the week, and after it the
// share used and which limit it is: `34% 5h`. The name comes last, since
// ahead of the bar it sat against the token count like a second figure. A bar is drawn as Claude Code's own usage screen draws one:
// the part used in a bright color, the part left in the same color dimmed.
// When a limit resets is on the card the pointer brings up, not here: a time
// beside a bar read as the bar counting that time down.
//
// The parts stand two cells apart whatever their figures come to. The meter
// keeps its width with blanks at its left, where it ends the line.
const Meter: ClientModule<MeterProps, number> = (props, surface) => {
  const { Box, Text } = surface.elements

  if (surface.state === undefined) {
    surface.setState(turnNow())
    surface.every(1000, () => {
      surface.setState(turnNow())
    })
  }

  const count = countText(props, turnNow())
  const share = (percent: number): string => `${Math.round(percent)}%`
  const limits = [
    { name: '5h', percent: props.fiveHour },
    { name: 'week', percent: props.week },
  ].flatMap(limit =>
    limit.percent === null ? [] : [{ name: limit.name, percent: limit.percent }],
  )
  const spare =
    COUNT -
    count.length +
    limits.reduce(
      (sum, limit) => sum + SHARE - share(limit.percent).length,
      0,
    )

  // The marks are colored and the words grey.
  return (
    <Box flexDirection="row">
      <Text>{' '.repeat(Math.max(0, spare))}</Text>
      <Text color={BLUE}>■ </Text>
      <Text dimColor>{count}</Text>
      {limits.flatMap(limit => {
        const color = markColor(limit.percent)

        return [
          <Text>{'  '}</Text>,
          <Text color={color} backgroundColor={TRACKS[color]}>
            {barFill(limit.percent)}
          </Text>,
          <Text dimColor>{` ${share(limit.percent)} ${limit.name}`}</Text>,
        ]
      })}
    </Box>
  )
}

export default Meter
