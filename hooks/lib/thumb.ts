// A picture's preview, drawn in character cells from a twelve by twelve grid
// of its pixels: six cells wide and three rows tall, which is a square on
// screen, since a cell is twice as tall as it is wide.

export type ThumbCell = {
  glyph: string
  color?: string
  backgroundColor?: string
}

// Pixels along a side of the grid a preview is drawn from.
export const THUMB_SIDE = 12

// The character for each pattern of a cell split two across and four down:
// bit (row * 2 + column) is set where that part is filled, row 0 at the top.
const OCTANTS = [
  ...' 𜺨𜺫🮂𜴀▘𜴁𜴂𜴃𜴄▝𜴅𜴆𜴇𜴈▀𜴉𜴊𜴋𜴌🯦𜴍𜴎𜴏𜴐𜴑𜴒𜴓𜴔𜴕𜴖𜴗𜴘𜴙𜴚𜴛𜴜𜴝𜴞𜴟🯧𜴠𜴡𜴢𜴣𜴤𜴥𜴦𜴧𜴨𜴩𜴪𜴫𜴬𜴭𜴮𜴯𜴰𜴱𜴲𜴳𜴴𜴵🮅𜺣𜴶𜴷𜴸𜴹𜴺𜴻𜴼𜴽𜴾𜴿𜵀𜵁𜵂𜵃𜵄▖𜵅𜵆𜵇𜵈▌𜵉𜵊𜵋𜵌▞𜵍𜵎𜵏𜵐▛𜵑𜵒𜵓𜵔𜵕𜵖𜵗𜵘𜵙𜵚𜵛𜵜𜵝𜵞𜵟𜵠𜵡𜵢𜵣𜵤𜵥𜵦𜵧𜵨𜵩𜵪𜵫𜵬𜵭𜵮𜵯𜵰𜺠𜵱𜵲𜵳𜵴𜵵𜵶𜵷𜵸𜵹𜵺𜵻𜵼𜵽𜵾𜵿𜶀𜶁𜶂𜶃𜶄𜶅𜶆𜶇𜶈𜶉𜶊𜶋𜶌𜶍𜶎𜶏▗𜶐𜶑𜶒𜶓▚𜶔𜶕𜶖𜶗▐𜶘𜶙𜶚𜶛▜𜶜𜶝𜶞𜶟𜶠𜶡𜶢𜶣𜶤𜶥𜶦𜶧𜶨𜶩𜶪𜶫▂𜶬𜶭𜶮𜶯𜶰𜶱𜶲𜶳𜶴𜶵𜶶𜶷𜶸𜶹𜶺𜶻𜶼𜶽𜶾𜶿𜷀𜷁𜷂𜷃𜷄𜷅𜷆𜷇𜷈𜷉𜷊𜷋𜷌𜷍𜷎𜷏𜷐𜷑𜷒𜷓𜷔𜷕𜷖𜷗𜷘𜷙𜷚▄𜷛𜷜𜷝𜷞▙𜷟𜷠𜷡𜷢▟𜷣▆𜷤𜷥█',
]

// The character for one pattern of a cell, by its bits.
export const octantAt = (bits: number): string => OCTANTS[bits] ?? ' '

// A cross four pixels by four across two cells, which is a square: the
// left cell holds its left half, the right cell its right half.
//   X..X
//   .XX.
//   .XX.
//   X..X
// Fine, in octants. Coarse, for a font without them, four by two in the
// quarter blocks every font has.
export const crossFace = (isFine: boolean): string =>
  isFine
    ? `${octantAt(1 + 8 + 32 + 64)}${octantAt(2 + 4 + 16 + 128)}`
    : '▚▞'

type Rgb = readonly [number, number, number]

const hex = ([r, g, b]: Rgb): string =>
  `#${[r, g, b].map(part => Math.round(part).toString(16).padStart(2, '0')).join('')}`

const mean = (colors: readonly Rgb[]): Rgb => {
  const count = Math.max(1, colors.length)
  const sum = colors.reduce<[number, number, number]>(
    (total, [r, g, b]) => [total[0] + r, total[1] + g, total[2] + b],
    [0, 0, 0],
  )

  return [sum[0] / count, sum[1] / count, sum[2] / count]
}

const light = ([r, g, b]: Rgb): number => 0.299 * r + 0.587 * g + 0.114 * b

// Reads the grid as written: six hex digits a pixel, row after row.
const parseThumb = (text: string): Rgb[] | null => {
  const clean = text.trim().toLowerCase()

  if (!/^[0-9a-f]+$/.test(clean) || clean.length !== THUMB_SIDE ** 2 * 6) {
    return null
  }

  const pixels: Rgb[] = []

  for (let at = 0; at < clean.length; at += 6) {
    pixels.push([
      parseInt(clean.slice(at, at + 2), 16),
      parseInt(clean.slice(at + 2, at + 4), 16),
      parseInt(clean.slice(at + 4, at + 6), 16),
    ])
  }

  return pixels
}

// The preview as rows of cells. Fine, a cell holds eight pixels in two
// colors: the lighter ones are the glyph, the darker the background. Coarse,
// for fonts without those glyphs, a cell holds two pixels, one over the other.
//
// With a gap, the last cell of each row is one color filling its left three
// quarters, so the next preview can stand right against this one and the two
// still read as two.
export const thumbRows = (
  text: string,
  isFine: boolean,
  hasGap = false,
): ThumbCell[][] => {
  const pixels = parseThumb(text)

  if (pixels === null) {
    return []
  }

  const at = (x: number, y: number): Rgb =>
    pixels[y * THUMB_SIDE + x] ?? [0, 0, 0]
  const rows: ThumbCell[][] = []

  if (!isFine) {
    // Each coarse pixel is the mean of a two by two block of the grid.
    const coarse = (x: number, y: number): Rgb =>
      mean([
        at(x * 2, y * 2),
        at(x * 2 + 1, y * 2),
        at(x * 2, y * 2 + 1),
        at(x * 2 + 1, y * 2 + 1),
      ])

    for (let row = 0; row < THUMB_SIDE / 4; row += 1) {
      const cells: ThumbCell[] = []

      for (let column = 0; column < THUMB_SIDE / 2; column += 1) {
        if (hasGap && column === THUMB_SIDE / 2 - 1) {
          cells.push({
            glyph: '▊',
            color: hex(mean([coarse(column, row * 2), coarse(column, row * 2 + 1)])),
          })

          continue
        }

        cells.push({
          glyph: '▀',
          color: hex(coarse(column, row * 2)),
          backgroundColor: hex(coarse(column, row * 2 + 1)),
        })
      }

      rows.push(cells)
    }

    return rows
  }

  for (let row = 0; row < THUMB_SIDE / 4; row += 1) {
    const cells: ThumbCell[] = []

    for (let column = 0; column < THUMB_SIDE / 2; column += 1) {
      const block: Rgb[] = []

      for (let y = 0; y < 4; y += 1) {
        for (let x = 0; x < 2; x += 1) {
          block.push(at(column * 2 + x, row * 4 + y))
        }
      }

      if (hasGap && column === THUMB_SIDE / 2 - 1) {
        cells.push({ glyph: '▊', color: hex(mean(block)) })

        continue
      }

      const middle = block.reduce((sum, one) => sum + light(one), 0) / 8
      const bright = block.filter(one => light(one) > middle + 1)
      const dark = block.filter(one => light(one) <= middle + 1)
      const bits = block.reduce(
        (sum, one, bit) => (light(one) > middle + 1 ? sum | (1 << bit) : sum),
        0,
      )

      cells.push(
        bits === 0
          ? { glyph: ' ', backgroundColor: hex(mean(dark)) }
          : {
              glyph: OCTANTS[bits] ?? ' ',
              color: hex(mean(bright)),
              backgroundColor: hex(mean(dark)),
            },
      )
    }

    rows.push(cells)
  }

  return rows
}

export const isPicture = (name: string): boolean =>
  /\.(?:png|jpe?g|gif|bmp|tiff?)$/i.test(name)
