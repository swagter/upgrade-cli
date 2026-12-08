import type { ClientModule } from 'claude-code'

// `small` draws with eight solid pixels to a character cell, which needs a
// font that has the block octants (Cascadia 2404 and later, and terminals
// that draw them on their own); `blocks` draws with four, which every font
// has, and stands two rows tall.
export type MascotProps = { color: string; style: 'small' | 'blocks' }

// Clawd, Claude Code's mascot, twelve pixels wide and four tall: a square
// body with two black eyes, an arm out each side, and four legs in two
// pairs. `#` is body, `o` an eye, `.` nothing. Each pose is the four rows.
//
// Drawn small, a character cell holds eight pixels, two across and four
// down, so the whole sprite is six cells wide and one row tall, and an
// eye is a pixel left out.
type Pose = readonly [string, string, string, string]

const BODY = '..########..'
const ARMS = '############'
const LEGS = '..#.#..#.#..'
const FACE = '..#o####o#..'

// From the top: the crown of the head, the eyes, the arms, the legs.
const POSES = {
  rest: [BODY, FACE, ARMS, LEGS],
  blink: [BODY, BODY, ARMS, LEGS],
  lookLeft: [BODY, '..o####o##..', ARMS, LEGS],
  lookRight: [BODY, '..##o####o..', ARMS, LEGS],
  // An arm lifts by moving its pixels from the arm row to the row above.
  waveRight: [BODY, '..#o####o###', '##########..', LEGS],
  waveLeft: [BODY, '###o####o#..', '..##########', LEGS],
  cheer: [BODY, '###o####o###', BODY, LEGS],
  // A foot taps by leaving the ground for a moment.
  tapRight: [BODY, FACE, ARMS, '..#.#..#....'],
  tapLeft: [BODY, FACE, ARMS, '....#..#.#..'],
} as const satisfies Record<string, Pose>

type PoseName = keyof typeof POSES

// The loop: each pose and how many ticks it holds. It starts and ends at
// rest, so it closes on itself with no jump.
const TICK_MS = 150

const LOOP: readonly (readonly [PoseName, number])[] = [
  ['rest', 16], ['blink', 1],
  ['rest', 12], ['lookLeft', 5], ['rest', 2], ['lookRight', 5],
  ['rest', 10], ['blink', 1],
  ['rest', 6], ['waveRight', 2], ['rest', 2], ['waveRight', 2], ['rest', 2],
  ['waveRight', 2],
  ['rest', 12], ['blink', 1],
  ['rest', 8], ['tapRight', 2], ['rest', 1], ['tapLeft', 2], ['rest', 1],
  ['tapRight', 2], ['rest', 1], ['tapLeft', 2],
  ['rest', 10], ['cheer', 4], ['rest', 2], ['cheer', 4],
  ['rest', 12], ['waveLeft', 2], ['rest', 2], ['waveLeft', 2],
  ['rest', 10], ['blink', 1], ['rest', 1], ['blink', 1],
]

const LOOP_TICKS = LOOP.reduce((sum, [, ticks]) => sum + ticks, 0)
// The character for each pattern of a cell split two across and four down:
// bit (row * 2 + column) is set where that part is filled, row 0 at the top.
// Unicode's block octants, with the older block characters where a pattern
// already had one.
const OCTANTS = [
  ...' 𜺨𜺫🮂𜴀▘𜴁𜴂𜴃𜴄▝𜴅𜴆𜴇𜴈▀𜴉𜴊𜴋𜴌🯦𜴍𜴎𜴏𜴐𜴑𜴒𜴓𜴔𜴕𜴖𜴗𜴘𜴙𜴚𜴛𜴜𜴝𜴞𜴟🯧𜴠𜴡𜴢𜴣𜴤𜴥𜴦𜴧𜴨𜴩𜴪𜴫𜴬𜴭𜴮𜴯𜴰𜴱𜴲𜴳𜴴𜴵🮅𜺣𜴶𜴷𜴸𜴹𜴺𜴻𜴼𜴽𜴾𜴿𜵀𜵁𜵂𜵃𜵄▖𜵅𜵆𜵇𜵈▌𜵉𜵊𜵋𜵌▞𜵍𜵎𜵏𜵐▛𜵑𜵒𜵓𜵔𜵕𜵖𜵗𜵘𜵙𜵚𜵛𜵜𜵝𜵞𜵟𜵠𜵡𜵢𜵣𜵤𜵥𜵦𜵧𜵨𜵩𜵪𜵫𜵬𜵭𜵮𜵯𜵰𜺠𜵱𜵲𜵳𜵴𜵵𜵶𜵷𜵸𜵹𜵺𜵻𜵼𜵽𜵾𜵿𜶀𜶁𜶂𜶃𜶄𜶅𜶆𜶇𜶈𜶉𜶊𜶋𜶌𜶍𜶎𜶏▗𜶐𜶑𜶒𜶓▚𜶔𜶕𜶖𜶗▐𜶘𜶙𜶚𜶛▜𜶜𜶝𜶞𜶟𜶠𜶡𜶢𜶣𜶤𜶥𜶦𜶧𜶨𜶩𜶪𜶫▂𜶬𜶭𜶮𜶯𜶰𜶱𜶲𜶳𜶴𜶵𜶶𜶷𜶸𜶹𜶺𜶻𜶼𜶽𜶾𜶿𜷀𜷁𜷂𜷃𜷄𜷅𜷆𜷇𜷈𜷉𜷊𜷋𜷌𜷍𜷎𜷏𜷐𜷑𜷒𜷓𜷔𜷕𜷖𜷗𜷘𜷙𜷚▄𜷛𜷜𜷝𜷞▙𜷟𜷠𜷡𜷢▟𜷣▆𜷤𜷥█',
]

// The same for a cell split two across and two down: bit 1 upper left, 2
// upper right, 4 lower left, 8 lower right.
const QUARTERS = ' ▘▝▀▖▌▞▛▗▚▐▜▄▙▟█'

const EYE = '#141413'

let tick = 0
let shown: PoseName = 'rest'

const poseAt = (at: number): PoseName => {
  let left = at % LOOP_TICKS

  for (const [name, ticks] of LOOP) {
    if (left < ticks) {
      return name
    }

    left -= ticks
  }

  return 'rest'
}

// The pose as one line: each cell takes two pixel columns and all four rows.
const lineOf = (pose: Pose): string => {
  let line = ''

  for (let x = 0; x < pose[0].length; x += 2) {
    let bits = 0

    for (let row = 0; row < 4; row += 1) {
      for (let column = 0; column < 2; column += 1) {
        if (pose[row]?.[x + column] === '#') {
          bits |= 1 << (row * 2 + column)
        }
      }
    }

    line += OCTANTS[bits] ?? ' '
  }

  return line
}

type Cell = { glyph: string; backgroundColor?: string }

// Two pixel rows as one row of cells, four pixels to a cell. An eye among
// them is the cell's background showing through the gap.
const cellsOf = (top: string, bottom: string): Cell[] => {
  const cells: Cell[] = []

  for (let x = 0; x < top.length; x += 2) {
    const pixels = [top[x], top[x + 1], bottom[x], bottom[x + 1]]
    const bits = pixels.reduce(
      (sum, pixel, at) => (pixel === '#' ? sum | (1 << at) : sum),
      0,
    )
    const glyph = QUARTERS[bits] ?? ' '

    cells.push(
      pixels.includes('o') ? { glyph, backgroundColor: EYE } : { glyph },
    )
  }

  return cells
}

const Mascot: ClientModule<MascotProps, number> = (props, surface) => {
  const { Box, Text } = surface.elements

  if (surface.state === undefined) {
    surface.setState(0)
    surface.every(TICK_MS, () => {
      tick += 1

      // A new drawing is asked for only when the pose changes.
      const next = poseAt(tick)

      if (next !== shown) {
        shown = next
        surface.setState(tick)
      }
    })
  }

  // With reduced motion it stays at rest.
  const pose: Pose = POSES[surface.isMotionReduced ? 'rest' : shown]

  if (props.style === 'small') {
    return (
      <Box flexDirection="row">
        <Text color={props.color}>{lineOf(pose)}</Text>
      </Box>
    )
  }

  return (
    <Box flexDirection="column">
      {[cellsOf(pose[0], pose[1]), cellsOf(pose[2], pose[3])].map(cells => (
        <Box flexDirection="row">
          {cells.map(cell => (
            <Text color={props.color} backgroundColor={cell.backgroundColor}>
              {cell.glyph}
            </Text>
          ))}
        </Box>
      ))}
    </Box>
  )
}

export default Mascot
