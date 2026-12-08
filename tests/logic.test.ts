import {
  describeUse,
  elapsed,
  isStopHold,
  feedOf,
  isActive,
  markOf,
  stepTab,
  tokensText,
} from '../hooks/features/agents'
import { tabAction } from '../hooks/client/tabkeys'
import { clockText, frameAt, FRAMES, secondsAt } from '../hooks/client/working'
import {
  feedPieces,
  lightOf,
  nextOf,
  withFiles,
} from '../hooks/features/agents'
import { LINK_RULE } from '../hooks/features/rules'
import {
  commandOf,
  feedTail,
  fitTables,
  hintsFor,
  MODES,
  ownTypeName,
  pushRows,
  savedTab,
  textRows,
  typeText,
  pastAdd,
  pastStep,
} from '../hooks/features/agents'
import { restOf } from '../hooks/features/mic'
import { wholeRows } from '../hooks/lib/os'
import { keyName, parseChord } from '../hooks/lib/format'
import { typedCommand } from '../hooks/features/instant'
import { placesFrom } from '../hooks/lib/os'
import { quickRows, quickStart, welcomeLine } from '../hooks/features/guide'
import { oneLine } from '../hooks/lib/format'
import { setupLink, setupSteps, setupText } from '../hooks/features/setup'
import { bmpGrid } from '../hooks/lib/os'
import { THANKS } from '../hooks/features/guide'
import { keptFiles } from '../hooks/features/attach'
import { lookRequest } from '../hooks/features/look'
import { shouldChime } from '../hooks/features/chime'
import { prefsFrom } from '../hooks/lib/prefs'
import { grabbed, linkCommand } from '../hooks/lib/os'
import { expect, test } from 'claude-code/testing'
import {
  barFill,
  countText,
  markColor,
  tokenCount,
} from '../hooks/client/meter'
import { guideKeys, guideText } from '../hooks/features/guide'
import { guidePieces } from '../hooks/features/menu'
import {
  defaultService,
  spoken,
  voiceMode,
  whyNot,
  wisprShortcuts,
  wisprTaps,
} from '../hooks/features/mic'
import { meterLine, usageRows } from '../hooks/features/usage'
import {
  hasLink,
  labelOf,
  linkKey,
  linkNote,
  linkTail,
  settleEdit,
  tagLinks,
  tagNear,
  tagPasted,
  tagSpans,
  trimLink,
} from '../hooks/lib/links'
import { thumbRows } from '../hooks/lib/thumb'

import { parsePaths } from '../hooks/features/attach'
import { hasSymbols, parseJsonc } from '../hooks/features/font'
import { frontMatter, treeLines } from '../hooks/features/skills'
import { circle, level } from '../hooks/lib/format'
import { highlight } from '../hooks/lib/highlight'
import { CODE_PALETTES } from '../hooks/lib/look'

test('a paste of file paths is read as files, prose is not', async () => {
  expect(parsePaths('C:\\Users\\me\\a.png\nC:\\Users\\me\\b c.txt', true)).toEqual([
    'C:\\Users\\me\\a.png',
    'C:\\Users\\me\\b c.txt',
  ])
  expect(parsePaths('"C:\\a b\\one.md" "C:\\two.md"', true)).toEqual([
    'C:\\a b\\one.md',
    'C:\\two.md',
  ])
  expect(parsePaths('/home/me/my\\ notes.md /tmp/x.log', false)).toEqual([
    '/home/me/my notes.md',
    '/tmp/x.log',
  ])
  expect(parsePaths('please look at /tmp/x.log', false)).toEqual([])
  expect(parsePaths('/tmp/x.log\nand then some words', false)).toEqual([])
})

test('a skill file gives its name and description', async () => {
  const text = '---\nname: deploy\ndescription: "Ships the app"\n---\n# Deploy\n'

  expect(frontMatter(text)).toEqual({
    name: 'deploy',
    description: 'Ships the app',
  })
  expect(frontMatter('# No front matter')).toEqual({
    name: null,
    description: '',
  })
})

test('a skill tree stems to each place and marks a differing copy', async () => {
  const index = {
    scannedAt: 0,
    places: [
      { dir: '/home/me/.claude/skills', label: '~ (all projects)', scope: 'user' as const },
      { dir: '/work/app/.claude/skills', label: '/work/app', scope: 'project' as const },
    ],
    skills: [],
  }
  const skill = {
    name: 'deploy',
    description: '',
    copies: [
      { dir: '/home/me/.claude/skills/deploy', hash: 'aaaa' },
      { dir: '/work/app/.claude/skills/deploy', hash: 'bbbb' },
    ],
  }

  expect(treeLines(index, skill)).toEqual([
    '├─ ~ (all projects)',
    '└─ /work/app  ≠',
  ])
})

test('code is colored by kind and keeps every character', async () => {
  const source = 'const n = 42 // count\nprint("hi")'
  const lines = highlight(source, 'ts', CODE_PALETTES.ocean)

  expect(lines?.map(runs => runs.map(run => run.text).join('')).join('\n')).toBe(
    source,
  )
  expect(lines?.[0]?.[0]).toEqual({
    text: 'const',
    color: CODE_PALETTES.ocean.keyword,
  })
  expect(lines?.[0]?.at(-1)?.color).toBe(CODE_PALETTES.ocean.comment)
  expect(lines?.[1]?.[0]?.color).toBe(CODE_PALETTES.ocean.call)
  expect(highlight('# Title', 'markdown', CODE_PALETTES.ocean)).toBe(null)
})

test('a settings file with comments and trailing commas is read', async () => {
  const text = '{\n  // a note\n  "a": "x // not a comment",\n  "b": [1, 2,],\n}\n'

  expect(parseJsonc(text)).toEqual({ a: 'x // not a comment', b: [1, 2] })
})

test('the meters run from empty to full', async () => {
  expect([level(0), level(50), level(100)]).toEqual(['▁', '▅', '█'])
  expect([circle(0), circle(50), circle(100)]).toEqual(['○', '◑', '●'])
})

test('a preview is three rows of six cells, fine or coarse', () => {
  // The left half of the picture white, the right half black.
  const grid = Array.from({ length: 144 }, (_, at) =>
    at % 12 < 6 ? 'ffffff' : '000000',
  ).join('')
  const fine = thumbRows(grid, true)
  const coarse = thumbRows(grid, false)

  expect(fine.length).toBe(3)
  expect(fine[0]?.length).toBe(6)
  expect(fine[0]?.[0]?.backgroundColor).toBe('#ffffff')
  expect(fine[0]?.[5]?.backgroundColor).toBe('#000000')
  expect(coarse[0]?.[0]).toEqual({
    glyph: '▀',
    color: '#ffffff',
    backgroundColor: '#ffffff',
  })
  expect(thumbRows('nonsense', true)).toEqual([])

  // Beside another preview, the last cell leaves a sliver free at its right.
  expect(thumbRows(grid, false, true)[0]?.[5]).toEqual({
    glyph: '▊',
    color: '#000000',
  })
  expect(thumbRows(grid, true, true)[0]?.[5]).toEqual({
    glyph: '▊',
    color: '#000000',
  })
  expect(thumbRows(grid, true, true)[0]?.[4]?.backgroundColor).toBe('#000000')
})

test('the small glyphs are drawn only where the terminal font is a Cascadia', () => {
  expect(hasSymbols(null)).toBe(true)
  expect(hasSymbols('Cascadia Code')).toBe(true)
  expect(hasSymbols('Paper Mono')).toBe(false)
  expect(hasSymbols('Paper Mono, Cascadia Mono')).toBe(false)
})

test('a usage mark is colored by how much is left', () => {
  expect(markColor(null)).toBe('#6A9BCC')
  expect(markColor(12)).toBe('#6A9BCC')
  expect(markColor(70)).toBe('#E0A84A')
  expect(markColor(89.9)).toBe('#E0A84A')
  expect(markColor(90)).toBe('#E0604F')
  expect(markColor(100)).toBe('#E0604F')
})

test('a usage bar fills from the left by eighths of a cell', () => {
  expect(barFill(0)).toBe('    ')
  expect(barFill(1)).toBe('▏   ')
  expect(barFill(25)).toBe('█   ')
  expect(barFill(50)).toBe('██  ')
  expect(barFill(62.5)).toBe('██▌ ')
  expect(barFill(100)).toBe('████')
  expect(barFill(140)).toBe('████')
})

test('tokens spent are shown as a number, for the session and in total', () => {
  expect([tokenCount(812), tokenCount(48_230), tokenCount(1_260_000)]).toEqual([
    '812',
    '48.2k',
    '1.3M',
  ])
  expect(tokenCount(482_300)).toBe('482k')

  const line = meterLine(
    {
      context: 12,
      fiveHour: { percent: 34, resetsAt: null },
      week: null,
      month: '2026-12',
      monthTokens: 900_000,
      sessionTokens: 48_230,
      totalTokens: 1_260_000,
    },
    0,
  )

  expect(line).toContain('session 48.2k tokens')
  expect(line).toContain('total 1.3M')
  expect(line).toContain('5h limit 34% used')
})

test('the card under the pointer spells each usage figure out', () => {
  const rows = usageRows({
    context: 12,
    fiveHour: { percent: 34, resetsAt: null },
    week: { percent: 91.4, resetsAt: '2026-12-10T09:00:00Z' },
    month: '2026-12',
    monthTokens: 900_000,
    sessionTokens: 48_230,
    totalTokens: 1_260_000,
  })

  expect(rows.map(row => row.name)).toEqual([
    'session',
    'total',
    '5h limit',
    'week limit',
    'context',
  ])
  expect(rows[0]?.value).toBe('48.2k tokens')
  expect(rows[1]?.note).toContain('900k of it this month')
  expect(rows[2]).toEqual({ name: '5h limit', value: '34% used', note: '66% left' })
  expect(rows[3]?.value).toBe('91% used')
  expect(rows[3]?.note).toMatch(/^9% left, resets [A-Z][a-z]{2} \d\d:\d\d$/)
})

test('the token count turns between session and total, by the clock', () => {
  const props = {
    sessionTokens: 48_230,
    totalTokens: 1_260_000,
    fiveHour: null,
    week: null,
  }

  expect(countText(props, 10)).toBe('session 48.2k')
  expect(countText(props, 11)).toBe('total 1.3M')
  // Nothing counted in the session yet: the total alone, never a zero.
  expect(countText({ ...props, sessionTokens: 0 }, 10)).toBe('total 1.3M')
})

test("Wispr Flow's own shortcuts are read from its settings", () => {
  const held = wisprShortcuts(
    JSON.stringify({
      prefs: { user: { shortcuts: { '27': 'dismiss', '160+220': 'ptt' } } },
    }),
  )

  expect(held).toEqual({ handsFree: null, pushToTalk: [160, 220] })

  const free = wisprShortcuts(
    JSON.stringify({
      prefs: { user: { shortcuts: { '162+91+32': 'popo', '160+220': 'ptt' } } },
    }),
  )

  expect(free.handsFree).toEqual([162, 91, 32])
  expect(wisprShortcuts('not json')).toEqual({ handsFree: null, pushToTalk: null })
})

const HOME = 'https://www.figma.com/design/AbC123/Landing-Page?node-id=1-2&t=xyz'
const CART = 'https://figma.com/board/Zz9/Cart%20flow'

test('a pasted Figma link becomes a tag, the same link the same tag', () => {
  const first = tagLinks(`see ${HOME}, then ${CART}.`, [])

  expect(first.text).toBe('see [figma1], then [figma2].')
  expect(first.links).toEqual([HOME, CART])

  const again = tagLinks(`and ${CART} again`, first.links)

  expect(again.text).toBe('and [figma2] again')
  expect(again.links).toEqual([HOME, CART])
  expect(tagLinks('https://example.com/figma.com', []).text).toBe(
    'https://example.com/figma.com',
  )
})

test('a tag is one piece: deleted whole, stepped over, opened by a press', () => {
  const links = [HOME]
  const text = 'make [figma1] real'
  const edit = { text, start: 0, end: 0, inputText: '', isPress: true }

  // Backspace right behind the tag takes all of it.
  expect(
    settleEdit(
      { ...edit, cursor: 13, start: 12, end: 13, key: 'backspace' },
      { text: 'make [figma1 real', cursor: 12 },
      links,
    ),
  ).toEqual({ text: 'make  real', cursor: 5 })

  // The right arrow at its start lands past its end, the left one back.
  expect(
    settleEdit(
      { ...edit, cursor: 5, start: 6, end: 6, key: 'right' },
      { text, cursor: 6 },
      links,
    ),
  ).toEqual({ text, cursor: 13 })
  expect(
    settleEdit(
      { ...edit, cursor: 13, start: 12, end: 12, key: 'left' },
      { text, cursor: 12 },
      links,
    ),
  ).toEqual({ text, cursor: 5 })

  // A press inside it opens it into the link, the caret after the link.
  expect(
    settleEdit({ ...edit, cursor: 18, start: 8, end: 8 }, { text, cursor: 8 }, links),
  ).toEqual({ text: `make ${HOME} real`, cursor: 5 + HOME.length })

  // A move no key made right after arrow keys is more arrow keys.
  expect(
    settleEdit(
      { ...edit, cursor: 13, start: 9, end: 9, isPress: false },
      { text, cursor: 9 },
      links,
    ),
  ).toEqual({ text, cursor: 5 })

  // A tag that names no link is plain text.
  expect(tagSpans('[figma7]', links)).toEqual([])
  expect(tagNear({ text, cursor: 18 }, links)?.index).toBe(0)
})

test('the model is told which link each tag in a message stands for', () => {
  const note = linkNote('build [figma2] like [figma2]', [HOME, CART])

  expect(note).toContain(`- [figma2] = ${CART}`)
  expect(note).not.toContain('[figma1]')
  expect(linkNote('no tags here', [HOME])).toBe('')
})

test('a service that fails to start says why, briefly', () => {
  expect(whyNot(new Error('no such\n  command'))).toBe(' (no such command)')
  expect(whyNot(undefined)).toBe('')
  expect(whyNot(new Error('x'.repeat(300))).length).toBe(123)
})

test('a link pasted in pieces still ends as one tidy tag', () => {
  // The whole link inside what was put in: the caret stays behind it.
  const whole = `look ${HOME} ok`
  const one = tagPasted({ text: whole, cursor: whole.length }, 5, whole.length, [])

  expect(one.text).toBe('look [figma1] ok')
  expect(one.cursor).toBe('look [figma1] ok'.length)
  expect(one.links).toEqual([HOME])

  // Its start already in the box, the rest just put in.
  const cut = 30
  const joined = tagPasted(
    { text: HOME, cursor: HOME.length },
    cut,
    HOME.length,
    [],
  )

  expect(joined.text).toBe('[figma1]')
  expect(joined.cursor).toBe(8)

  // A link the paste did not touch is left as it stands.
  const apart = `${HOME} and more`
  const left = tagPasted(
    { text: apart, cursor: apart.length },
    HOME.length + 1,
    apart.length,
    [],
  )

  expect(left.text).toBe(apart)

  // The piece after a tag: all of it up to the first blank goes on the link.
  expect(linkTail('ge?node-id=120-345&t=abc next')).toBe(
    'ge?node-id=120-345&t=abc',
  )
  expect(linkTail(' next')).toBe('')
})

test('two copies of one frame are one tag, whatever token each copy carries', () => {
  const first = 'https://www.figma.com/design/AbC123/Board?node-id=120-345&t=q1W2e3-4'
  const again = 'https://www.figma.com/design/AbC123/Board-v2?node-id=120%3A345&t=zZ9-11&m=dev'
  const other = 'https://www.figma.com/design/AbC123/Board?node-id=120-999&t=q1W2e3-4'

  expect(linkKey(first)).toBe('AbC123#120-345')
  expect(linkKey(again)).toBe(linkKey(first))
  expect(linkKey(other)).not.toBe(linkKey(first))

  const one = tagLinks(`use ${first}`, [])
  const two = tagLinks(`and again ${again} but not ${other}`, one.links)

  expect(two.text).toBe('and again [figma1] but not [figma2]')
  // The tag keeps its number and takes the newest copy of the link.
  expect(two.links).toEqual([again, other])

  const box = `${first} then ${again}`
  const both = tagPasted({ text: box, cursor: box.length }, 0, box.length, [])

  expect(both.text).toBe('[figma1] then [figma1]')
})

test('what was said goes in with a blank where it would run into a word', () => {
  expect(spoken('hello there', '')).toBe('hello there')
  expect(spoken('hello there', 'fix this')).toBe(' hello there')
  expect(spoken('hello there', 'fix this ')).toBe('hello there')
})

test('a link with brackets in its file name is taken whole', () => {
  const link =
    'https://www.figma.com/file/XyZ789/Sample-Kit-(Community)?node-id=0-1&t=AbC-1'
  const asked = tagLinks(`does ${link}? work`, [])

  expect(asked.text).toBe('does [figma1]? work')
  expect(asked.links).toEqual([link])

  // Brackets around a link are the sentence's, as is a full stop behind it.
  expect(tagLinks(`(see ${link}).`, []).text).toBe('(see [figma1]).')
  expect(trimLink('https://www.figma.com/file/K/Name-(Draft)')).toBe(
    'https://www.figma.com/file/K/Name-(Draft)',
  )
  expect(trimLink('https://www.figma.com/file/K/Name),')).toBe(
    'https://www.figma.com/file/K/Name',
  )
})

test('with shortening on for every link, each takes a tag named for its site', () => {
  const repo = 'https://github.com/acme/widgets/pull/42'
  const gist = 'https://gist.github.com/acme/abc123'
  const news = 'https://www.bbc.co.uk/news/technology-1'
  const text = `compare ${repo} with ${HOME}, ${gist} and ${news}.`

  // Off, only the Figma link is a tag.
  expect(tagLinks(text, []).text).toBe(
    `compare ${repo} with [figma1], ${gist} and ${news}.`,
  )
  expect(hasLink(repo)).toBe(false)
  expect(hasLink(repo, true)).toBe(true)

  // On, every link is, numbered among those of its own site.
  const all = tagLinks(text, [], true)

  expect(all.text).toBe('compare [github1] with [figma1], [github2] and [bbc1].')
  expect(all.links).toEqual([repo, HOME, gist, news])
  expect([labelOf(repo), labelOf(news), labelOf('http://127.0.0.1:3000/x')]).toEqual([
    'github',
    'bbc',
    'link',
  ])

  // The same link again is the same tag, and each tag finds its link.
  expect(tagLinks(`again ${gist}`, all.links, true).text).toBe('again [github2]')
  expect(tagSpans(all.text, all.links).map(span => span.index)).toEqual([0, 1, 2, 3])
  expect(linkNote('see [github2]', all.links)).toContain(`- [github2] = ${gist}`)
})

test('the guide names every command and the shortcuts as they are set', () => {
  const guide = guideText(guideKeys({ attachKey: 'alt+u', micKey: '' }))

  for (const command of [
    'attach',
    'shorten',
    'mic',
    'usage-meter',
    'look',
    'font',
    'skill-manager',
    'chime',
    'guide',
  ]) {
    expect(guide).toContain(`/${command}`)
  }

  // A shortcut set otherwise shows as set; one turned off is left out.
  expect(guide).toContain('+ button, alt+u, /attach')
  expect(guide).toContain('mic button, /mic')
  expect(guide.split('\n')[0]).toBe('1UP · power-ups for Claude Code')
})

test('a link goes to its app through the system, with no key pressed', () => {
  const link = 'wispr-flow://start-hands-free'

  expect(linkCommand('windows', link)).toEqual([
    'rundll32.exe',
    'url.dll,FileProtocolHandler',
    link,
  ])
  expect(linkCommand('mac', link)).toEqual(['open', link])
  // Behind the terminal, so what the app types lands in the prompt.
  expect(linkCommand('mac', link, true)).toEqual(['open', '-g', link])
  expect(linkCommand('windows', link, true)).toEqual(linkCommand('windows', link))
  expect(linkCommand('linux', link)).toEqual(['xdg-open', link])
})

test('Wispr Flow is started by a double tap of the shortcut its settings name', () => {
  // Left Shift + backslash for dictation, and no hands-free shortcut.
  const set = wisprShortcuts(
    JSON.stringify({ prefs: { user: { shortcuts: { '27': 'dismiss', '160+220': 'ptt' } } } }),
  )

  expect(wisprTaps(set, true)).toEqual({ keys: [160, 220], times: 2 })
  expect(wisprTaps(set, false)).toEqual({ keys: [160, 220], times: 1 })

  // A hands-free shortcut of its own is pressed once, to start and to end.
  const own = { handsFree: [162, 91, 32], pushToTalk: [160, 220] }

  expect(wisprTaps(own, true)).toEqual({ keys: [162, 91, 32], times: 1 })
  expect(wisprTaps(own, false)).toEqual({ keys: [162, 91, 32], times: 1 })
  expect(wisprTaps({ handsFree: null, pushToTalk: null }, true)).toBeUndefined()
})

test('one reading of the clipboard says files or text', () => {
  expect(grabbed('files\r\nC:\\a\\cat.png\r\nC:\\a\\dog.png\r\n')).toEqual({
    files: ['C:\\a\\cat.png', 'C:\\a\\dog.png'],
    text: '',
  })
  // "hi" and a line break, as base64 of its UTF-16 units.
  expect(grabbed('text\r\naABpAA0ACgA=\r\n')).toEqual({ files: [], text: 'hi\n' })
  expect(grabbed('')).toEqual({ files: [], text: '' })
})

test('the guide colors commands, keys and arguments apart', () => {
  expect(guidePieces('+ button, alt+a, /attach')).toEqual([
    { text: '+ button', kind: 'plain' },
    { text: ', ', kind: 'plain' },
    { text: 'alt+a', kind: 'key' },
    { text: ', ', kind: 'plain' },
    { text: '/attach', kind: 'command' },
  ])
  expect(guidePieces('/shorten [on | off]')).toEqual([
    { text: '/shorten', kind: 'command' },
    { text: ' [on | off]', kind: 'args' },
  ])
  expect(guidePieces('Enter on an empty input')).toEqual([
    { text: 'Enter', kind: 'key' },
    { text: ' on an empty input', kind: 'plain' },
  ])
})

test('the chime sounds for a finished task as the menu has it', () => {
  const task = { durationMs: 45_000, isAborted: false }

  expect(shouldChime('all', 5, task)).toBe(true)
  expect(shouldChime('long', 5, task)).toBe(false)
  expect(shouldChime('long', 5, { ...task, durationMs: 6 * 60_000 })).toBe(true)
  expect(shouldChime('off', 5, task)).toBe(false)
  // A quick reply, a stopped task and a subagent's run get none.
  expect(shouldChime('all', 5, { ...task, durationMs: 4_000 })).toBe(false)
  expect(shouldChime('all', 5, { ...task, isAborted: true })).toBe(false)
  expect(shouldChime('all', 5, { ...task, agentId: 'a1' })).toBe(false)
})

test('the choices start as installed and keep what was chosen', () => {
  expect(prefsFrom(undefined, undefined)).toEqual({
    links: 'figma',
    chime: 'all',
    mascot: true,
  })
  // What the older store said of every link is carried over.
  expect(prefsFrom(undefined, true).links).toBe('all')
  expect(prefsFrom({ links: 'off', chime: 'long', mascot: false }, true)).toEqual({
    links: 'off',
    chime: 'long',
    mascot: false,
  })
  expect(prefsFrom({ links: 'sideways', mascot: 'yes' }, undefined)).toEqual({
    links: 'figma',
    chime: 'all',
    mascot: true,
  })
})

test('a look is asked for by its part first: ui or code', () => {
  expect(lookRequest('ui blue')).toEqual({ kind: 'accent', name: 'blue' })
  expect(lookRequest('ui lines')).toEqual({ kind: 'lines' })
  expect(lookRequest('code ocean')).toEqual({ kind: 'code', name: 'ocean' })
  expect(lookRequest('code default')).toEqual({ kind: 'code', name: 'engine' })
  expect(lookRequest('')).toEqual({ kind: 'open' })
  expect(lookRequest('ui')).toEqual({ kind: 'open' })
  expect(lookRequest('reset')).toEqual({ kind: 'reset' })
  // A color by itself still goes to its own part.
  expect(lookRequest('purple')).toEqual({ kind: 'accent', name: 'purple' })
  expect(lookRequest('warm')).toEqual({ kind: 'code', name: 'warm' })
  // A code palette is no UI color, and says so.
  expect(lookRequest('ui ocean').kind).toBe('unknown')
  expect(lookRequest('code blue').kind).toBe('unknown')
})

test('files kept for a session come back whole, and nothing else does', () => {
  expect(
    keptFiles([
      { path: '/a/cat.png', name: 'cat.png', size: 12, thumb: 'a1b2c3' },
      { path: '/a/notes.md', name: 'notes.md', size: 3 },
      { path: 7, name: 'bad', size: 1 },
      'nonsense',
    ]),
  ).toEqual([
    { path: '/a/cat.png', name: 'cat.png', size: 12, thumb: 'a1b2c3' },
    { path: '/a/notes.md', name: 'notes.md', size: 3 },
  ])
  expect(keptFiles(undefined)).toEqual([])
})

test('a picture a Mac shrank is read into the grid a chip draws', () => {
  // Two by two, 24 bits, stored last row first, each row padded to 8 bytes.
  const head = '424d' + '46000000' + '00000000' + '36000000'
  const info =
    '28000000' + '02000000' + '02000000' + '0100' + '1800' + '00'.repeat(24)
  const rows = 'ff0000' + '00ff00' + '0000' + '0000ff' + 'ffffff' + '0000'

  // Top row red then white, bottom row blue then green.
  expect(bmpGrid(head + info + rows, 2)).toBe('ff0000ffffff0000ff00ff00')
  expect(bmpGrid(head + info + rows, 3)).toBe(null)
  expect(bmpGrid('not a picture', 2)).toBe(null)
})

test('the thanks said once after installing names the author', () => {
  expect(THANKS).toBe(
    'Thanks for installing upgrade-cli by Jorg Cimperman (https://x.com/jorgcimperman)',
  )
})

test('the Wispr Flow guide leads a Mac through both permissions, in order', () => {
  const mac = setupSteps('mac', 'alt+d')

  expect(mac.map(step => step.action)).toEqual([
    'wispr',
    'microphone',
    'accessibility',
    'use',
    undefined,
    undefined,
  ])
  expect(setupLink('mac', 'microphone')).toBe(
    'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
  )
  expect(setupLink('mac', 'accessibility')).toBe(
    'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
  )
  // Windows has no page for Accessibility, and no step for it.
  expect(setupLink('windows', 'accessibility')).toBe(undefined)
  expect(setupLink('windows', 'microphone')).toBe('ms-settings:privacy-microphone')
  expect(setupSteps('windows', '').some(step => step.action === 'accessibility')).toBe(false)
  expect(setupText('mac', 'alt+d').split('\n')[0]).toBe('1UP · Wispr Flow on macOS')
  expect(setupText('mac', 'alt+d')).toContain(
    'press the mic button or option+d',
  )
  expect(setupText('windows', 'option+d')).toContain(
    'press the mic button or alt+d',
  )
  expect(setupText('mac', '')).not.toContain(' or .')
})

test('the welcome is the thanks, then a quick start with the keys in use', () => {
  const keys = guideKeys({ attachKey: 'alt+u', micKey: '', imageKey: '' })
  const lines = quickStart(keys)
  const said = welcomeLine(keys)

  // One line: a toast draws no line breaks.
  expect(said).not.toMatch(/[\r\n]/)
  expect(said.startsWith(`${THANKS}. Quick start: `)).toBe(true)
  expect(said).toContain('+ or alt+u: attach files')
  expect(said).toContain('? or alt+g: the menu')
  expect(said).not.toContain('copied picture')
  expect(said.endsWith(' · /guide: everything else')).toBe(true)
  // A key turned off leaves its button, and no dangling "or".
  expect(lines.some(line => line.startsWith('mic  '))).toBe(true)
  expect(quickRows(keys).some(row => row[0] === 'mic')).toBe(true)
  expect(lines.at(-1)).toMatch(/^\/guide\s+everything else$/)
  // Short enough to read at a glance.
  expect(quickStart(guideKeys({})).length).toBe(6)
})

test('a text for a toast is one line', () => {
  expect(oneLine('one\n\ntwo\r\n  three  ')).toBe('one · two · three')
  expect(oneLine('a    b')).toBe('a b')
  expect(oneLine('plain')).toBe('plain')
  expect(oneLine('\n')).toBe('')
})

test('folders follow the machine: its variables first, the usual place last', () => {
  const windows = placesFrom('windows', {
    USERPROFILE: 'D:\\People\\ana',
    LOCALAPPDATA: 'E:\\Local\\',
    TEMP: 'T:\\tmp',
    CLAUDE_CONFIG_DIR: 'D:\\cc',
  })

  expect(windows.temp).toBe('T:\\tmp')
  expect(windows.local).toBe('E:\\Local')
  expect(windows.fonts).toBe('E:\\Local\\Microsoft\\Windows\\Fonts')
  // Not set: under the home folder, wherever that is.
  expect(windows.roaming).toBe('D:\\People\\ana\\AppData\\Roaming')
  expect(windows.claude).toBe('D:\\cc')

  const mac = placesFrom('mac', { HOME: '/Users/ana', TMPDIR: '/var/folders/x/T/' })

  expect(mac.temp).toBe('/var/folders/x/T')
  expect(mac.fonts).toBe('/Users/ana/Library/Fonts')
  expect(mac.config).toBe('/Users/ana/Library/Application Support')
  expect(mac.xdg).toBe('/Users/ana/.config')
  expect(mac.claude).toBe('/Users/ana/.claude')

  const linux = placesFrom('linux', {
    HOME: '/home/ana',
    XDG_CONFIG_HOME: '/home/ana/cfg',
    XDG_DATA_HOME: '/data/ana',
  })

  expect(linux.temp).toBe('/tmp')
  expect(linux.config).toBe('/home/ana/cfg')
  expect(linux.fonts).toBe('/data/ana/fonts')
  expect(placesFrom('linux', { HOME: '/home/ana' }).fonts).toBe(
    '/home/ana/.local/share/fonts',
  )
})

test('an agent at work is told from one that rests or has ended', () => {
  expect(['pending', 'running', 'waiting'].every(isActive)).toBe(true)
  expect(['idle', 'completed', 'failed', 'killed'].some(isActive)).toBe(false)
  expect(markOf('running')).toBe('●')
  expect(markOf('completed')).toBe('✓')
  expect(markOf('failed')).toBe('✗')
})

test('a refusal after a Stop is told from any other', () => {
  expect(
    isStopHold('the session was stopped and nobody has sent input since'),
  ).toBe(true)
  expect(isStopHold('20 agents are running already')).toBe(false)
})

test('how long an agent has run reads in seconds, minutes, then hours', () => {
  expect(elapsed(-5)).toBe('0s')
  expect(elapsed(42_000)).toBe('42s')
  expect(elapsed(125_000)).toBe('2m 5s')
  expect(elapsed(3_780_000)).toBe('1h 3m')
})

test('tokens are a share of the context where the context is known', () => {
  expect(tokensText(900, 0)).toBe('900 tokens')
  expect(tokensText(50_000, 200_000)).toBe('50k tokens (25% of its context)')
})

test('tabs are walked around their ends', () => {
  const tabs = ['new', 'a', 'b']

  expect(stepTab(tabs, 'new', 1)).toBe('a')
  expect(stepTab(tabs, 'b', 1)).toBe('new')
  expect(stepTab(tabs, 'new', -1)).toBe('b')
  expect(stepTab(tabs, 'gone', 1)).toBe('a')
})

test('a tool call reads as one line', () => {
  expect(describeUse('Bash', { command: 'npm test\nnpm run build' })).toBe(
    '$ npm test',
  )
  expect(describeUse('Read', { file_path: 'src/app.ts' })).toBe(
    'Read src/app.ts',
  )
  expect(describeUse('TaskList', {})).toBe('TaskList')
})

test("an agent's activity lists what it said and each tool it used", () => {
  const feed = feedOf([
    { role: 'user', text: 'Find the slow query', toolUses: [] },
    {
      role: 'assistant',
      text: 'Looking at the logs.\nThen the schema.',
      toolUses: [
        { tool: 'Grep', input: { pattern: 'SELECT' } },
        { tool: 'Bash', input: { command: 'make lint' }, isError: true },
      ],
    },
  ])

  // As a chat: what it was told, what it said in full, the tools it used,
  // a blank row between messages. The first letter says whose row it is.
  expect(feed).toEqual([
    'uFind the slow query',
    'aLooking at the logs.\nThen the schema.',
    't▸ Grep SELECT',
    't▸ $ make lint  ✗',
  ])
  expect(
    feedOf(
      Array.from({ length: 40 }, (_, index) => ({
        role: 'assistant' as const,
        text: `step ${index}`,
        toolUses: [],
      })),
    ).at(-1),
  ).toBe('astep 39')
})

test("the mic uses Claude Code's own voice unless there is none", () => {
  expect(defaultService(['builtin', 'wispr', 'system'])).toBe('builtin')
  expect(defaultService(['wispr', 'system'])).toBe('system')
  expect(defaultService(['system'])).toBe('system')
})

test('voice mode is read from the settings, the older spelling too', () => {
  expect(voiceMode({ enabled: true, mode: 'hold' }, undefined)).toEqual({
    isOn: true,
    isHold: true,
  })
  expect(voiceMode({ enabled: false, mode: 'tap' }, true)).toEqual({
    isOn: false,
    isHold: false,
  })
  expect(voiceMode(undefined, true)).toEqual({ isOn: true, isHold: true })
  expect(voiceMode(undefined, undefined).isOn).toBe(false)
})

test("a typed line is told as one of the mod's commands, with what follows it", () => {
  expect(typedCommand('/agents')).toEqual({ name: 'agents', args: '' })
  expect(typedCommand('  /look ui blue  ')).toEqual({
    name: 'look',
    args: 'ui blue',
  })
  expect(typedCommand('/skill-manager tree')?.name).toBe('skill-manager')
  // Claude Code's own commands, and plain text, are left to it.
  expect(typedCommand('/compact')).toBeUndefined()
  expect(typedCommand('run /agents for me')).toBeUndefined()
  expect(typedCommand('')).toBeUndefined()
})

test("the agents pane's keys ask for a tab, or for the field to type in", () => {
  expect(tabAction('left')).toEqual({ step: -1 })
  expect(tabAction('right')).toEqual({ step: 1 })
  expect(tabAction('3')).toEqual({ jump: 3 })
  expect(tabAction('n')).toEqual({ act: 'new' })
  expect(tabAction('return')).toEqual({ act: 'type' })
  expect(tabAction('l')).toEqual({ step: 1 })
  expect(tabAction('[')).toEqual({ step: -1 })
  expect(tabAction('x')).toBeUndefined()
  expect(tabAction('0')).toBeUndefined()
})

test('a shortcut reads the same however a keyboard names its keys', () => {
  const alt = { key: 'a', ctrl: false, shift: false, meta: true }

  expect(parseChord('alt+a')).toEqual(alt)
  expect(parseChord('Option+A')).toEqual(alt)
  expect(parseChord('opt + a')).toEqual(alt)
  expect(parseChord('meta+a')).toEqual(alt)
  expect(parseChord('control+shift+enter')).toEqual({
    key: 'return',
    ctrl: true,
    shift: true,
    meta: false,
  })
  // A key a terminal never passes on binds nothing, not the bare letter.
  expect(parseChord('cmd+a')).toBeUndefined()
  expect(parseChord('win+a')).toBeUndefined()
  expect(parseChord('alt')).toBeUndefined()
})

test('a shortcut is named as the keyboard in front of the person names it', () => {
  expect(keyName('alt+a', true)).toBe('option+a')
  expect(keyName('option+a', false)).toBe('alt+a')
  expect(keyName('ctrl+shift+g', true)).toBe('ctrl+shift+g')
  expect(keyName('', true)).toBe('')
})

const agentRow = (id: string, status: string) => ({
  id,
  name: id,
  type: 'general-purpose',
  status,
  label: '',
  model: '',
  effort: '',
  startTime: 0,
  tokens: 0,
  window: 0,
  cwd: '/work',
})

test('the steps between two things an agent said fold into one piece', () => {
  expect(
    feedPieces([
      'uFind the slow query',
      'aLooking.',
      't▸ Grep SELECT',
      't▸ $ make lint  ✗',
      'aFound it.',
      't▸ Read notes.md',
    ]),
  ).toEqual([
    { kind: 'u', text: 'Find the slow query' },
    { kind: 'a', text: 'Looking.' },
    { kind: 't', steps: ['Grep SELECT', '$ make lint  ✗'] },
    { kind: 'a', text: 'Found it.' },
    { kind: 't', steps: ['Read notes.md'] },
  ])
  expect(feedPieces([])).toEqual([])
})

test('a press on a setting moves it to the next choice, round to the first', () => {
  expect(nextOf(['', 'low', 'high'], '')).toBe('low')
  expect(nextOf(['', 'low', 'high'], 'high')).toBe('')
  // A value that is not one of the choices starts over.
  expect(nextOf(['a', 'b'], 'x')).toBe('b')
  expect(nextOf(['only'], 'only')).toBe('only')
})

test('the agents button is yellow for news, green for work, else plain', () => {
  const list = [agentRow('a1', 'running'), agentRow('a2', 'completed')]

  expect(lightOf(list, ['a2'])).toBe('attention')
  expect(lightOf(list, [])).toBe('working')
  expect(lightOf([agentRow('a2', 'completed')], [])).toBe('')
  // News about a tab that is gone lights nothing.
  expect(lightOf([agentRow('a2', 'completed')], ['a9'])).toBe('')
  expect(lightOf([], [])).toBe('')
})

test('a task names the files it carries, for the agent to read', () => {
  expect(withFiles('Sum it up', [])).toBe('Sum it up')

  const task = withFiles('Sum it up', [
    { path: '/work/notes.md', size: 2048 },
    { path: '/work/shot.png', size: 10 },
  ])

  expect(task.startsWith('Sum it up\n\nAttached files')).toBe(true)
  expect(task).toContain('- /work/notes.md (2 KB)')
  expect(task).toContain('- /work/shot.png (10 B)')
  expect(task).toContain('Read tool')
})

test('the working mark turns up and back down, and its seconds count on', () => {
  const span = FRAMES.length * 2 - 2
  const turn = Array.from({ length: span + 1 }, (_, tick) => frameAt(tick))

  expect(turn[0]).toBe(FRAMES[0])
  expect(turn[FRAMES.length - 1]).toBe(FRAMES[FRAMES.length - 1])
  // Back down the same way, and round to the start with no jump.
  expect(turn[FRAMES.length]).toBe(FRAMES[FRAMES.length - 2])
  expect(turn[span]).toBe(FRAMES[0])
  // Each step is to a neighbouring mark.
  for (let tick = 0; tick < span; tick += 1) {
    const here = FRAMES.indexOf(frameAt(tick) as (typeof FRAMES)[number])
    const there = FRAMES.indexOf(frameAt(tick + 1) as (typeof FRAMES)[number])

    expect(Math.abs(here - there)).toBe(1)
  }

  // Told 27 seconds at tick 10: a second on for every 1000 ms of ticks.
  expect(secondsAt(27, 10, 10)).toBe(27)
  expect(secondsAt(27, 10, 18)).toBe(27)
  expect(secondsAt(27, 10, 19)).toBe(28)
  expect(clockText(27)).toBe('27s')
  expect(clockText(61)).toBe('1m 1s')
  expect(clockText(3720)).toBe('1h 2m')
})

test('the link rule asks for links to folders, websites and folders to fill', () => {
  expect(LINK_RULE).toContain('file:///')
  expect(LINK_RULE).toMatch(/website/i)
  expect(LINK_RULE).toMatch(/put files or data into/)
  expect(LINK_RULE).toMatch(/never make up/i)
})

test('phrases are read as they are written, and the end places only the rest', () => {
  // A row still being written is left for the next reading.
  expect(wholeRows('find the slow\r\nquery in the')).toEqual(['find the slow'])
  expect(wholeRows('\uFEFFfind the slow\nquery\n')).toEqual([
    'find the slow',
    'query',
  ])
  expect(wholeRows('')).toEqual([])

  // Nothing placed while listening: all of it at the end.
  expect(restOf('find the slow query', [])).toBe('find the slow query')
  // Some placed: only what follows.
  expect(restOf('find the slow query', ['find the slow'])).toBe('query')
  expect(restOf('find the slow query', ['find the slow', 'query'])).toBe('')
  // What was placed does not open the whole: nothing is placed twice.
  expect(restOf('find the slow query', ['something else'])).toBe('')
})

test('Up and Down walk what was written, and come back to what was typed', () => {
  expect(pastAdd([], '  ')).toEqual([])
  expect(pastAdd(['a'], ' a ')).toEqual(['a'])
  expect(pastAdd(['a'], 'b')).toEqual(['a', 'b'])

  const start = { list: ['first', 'second'], at: -1, held: '' }

  // Nothing newer than what is being typed.
  expect(pastStep(start, 1, 'half')).toBeUndefined()

  const one = pastStep(start, -1, 'half')

  expect(one).toEqual({
    walk: { list: ['first', 'second'], at: 1, held: 'half' },
    text: 'second',
  })

  const two = pastStep(one?.walk ?? start, -1, 'second')

  expect(two?.text).toBe('first')
  // Nothing older: the ring goes on to the tabs.
  expect(pastStep(two?.walk ?? start, -1, 'first')).toBeUndefined()
  expect(pastStep(two?.walk ?? start, 1, 'first')?.text).toBe('second')
  // Past the newest: what was being typed is back.
  expect(pastStep(one?.walk ?? start, 1, 'second')).toEqual({
    walk: { list: ['first', 'second'], at: -1, held: '' },
    text: 'half',
  })
  expect(pastStep({ list: [], at: -1, held: '' }, -1, '')).toBeUndefined()
})

test('a line that starts with a slash is a command, a path is not', () => {
  expect(commandOf('/model')).toEqual({ name: 'model', args: '' })
  expect(commandOf(' /mic  switch now ')).toEqual({
    name: 'mic',
    args: 'switch now',
  })
  expect(commandOf('/tmp/log.txt is too long')).toBeUndefined()
  expect(commandOf('find the slow query')).toBeUndefined()
  expect(commandOf('/')).toBeUndefined()

  const names = ['compact', 'config', 'model', 'recompile']

  // Those that begin with it come before those that hold it.
  expect(hintsFor('/com', names)).toEqual(['compact', 'recompile'])
  expect(hintsFor('/', names)).toEqual(names)
  // Past the name, or no command at all: no hints.
  expect(hintsFor('/model opus', names)).toEqual([])
  expect(hintsFor('compact', names)).toEqual([])
})

test('a table too wide for the pane is written out row by row', () => {
  const table = [
    'Where they form:',
    '',
    '| Setting | What happens | Examples |',
    '|---|---|---|',
    '| Hotspots | A plume of hot mantle rises | Hawaii, Yellowstone |',
    '| **Ridges** | Plates pull apart | Iceland |',
    '',
    'After it.',
  ].join('\n')

  // Room enough: as written.
  expect(fitTables(table, 120)).toBe(table)
  // Too narrow: each row under its first cell, each cell beside its column.
  expect(fitTables(table, 40)).toBe(
    [
      'Where they form:',
      '',
      '**Hotspots**',
      '- What happens: A plume of hot mantle rises',
      '- Examples: Hawaii, Yellowstone',
      '',
      '**Ridges**',
      '- What happens: Plates pull apart',
      '- Examples: Iceland',
      '',
      '',
      'After it.',
    ].join('\n'),
  )

  // A table in a code fence is text, and a line with a bar is no table.
  const fenced = ['```', '| a | b |', '|---|---|', '| 1 | 2 |', '```'].join('\n')

  expect(fitTables(fenced, 4)).toBe(fenced)
  expect(fitTables('this | that\n---\nmore', 4)).toBe('this | that\n---\nmore')
})

test('a mode has a type of the pane for each kind it knows, read back as kind and mode', () => {
  expect(MODES.map(([mode]) => mode)).toEqual([
    'auto',
    'default',
    'acceptEdits',
    'plan',
  ])
  expect(ownTypeName('general-purpose', 'auto')).toBe('pane-general-auto')
  expect(ownTypeName('Explore', 'acceptEdits')).toBe('pane-explore-acceptedits')
  // A kind of another plugin, or a mode not offered: started as it is.
  expect(ownTypeName('lab:runner', 'auto')).toBeUndefined()
  expect(ownTypeName('Plan', 'bypassPermissions')).toBeUndefined()

  expect(typeText('1up:pane-explore-acceptedits')).toBe(
    'Explore · accept edits mode',
  )
  expect(typeText('pane-general-default')).toBe('General · ask mode')
  expect(typeText('Explore')).toBe('Explore')
})

test('an agent handing its answer back is no step it took', () => {
  expect(
    feedOf([
      {
        role: 'assistant',
        text: 'Done.',
        toolUses: [
          { tool: 'SubagentHandback', input: { report: 'Done.' } },
          { tool: 'Grep', input: { pattern: 'SELECT' } },
        ],
      },
    ]),
  ).toEqual(['aDone.', 't▸ Grep SELECT'])
})

test('a conversation is kept from its end, and a kept tab is read with care', () => {
  expect(feedTail(['aaaa', 'bbbb', 'cc'], 6)).toEqual(['bbbb', 'cc'])
  // The newest is kept however long it is.
  expect(feedTail(['aaaa', 'bbbbbbbbbb'], 3)).toEqual(['bbbbbbbbbb'])
  expect(feedTail([], 10)).toEqual([])

  expect(savedTab(undefined)).toBeUndefined()
  expect(savedTab({ row: { name: 'no id' } })).toBeUndefined()
  expect(
    savedTab({
      row: { id: 'z9', name: 'Old agent', status: 'completed', tokens: 'many' },
      task: 'Find it',
      feed: ['uFind it', 7, 'aFound it.'],
      cwd: '/work',
      savedAt: 12,
    }),
  ).toEqual({
    row: {
      id: 'z9',
      name: 'Old agent',
      type: '',
      status: 'completed',
      label: '',
      model: '',
      effort: '',
      startTime: 0,
      tokens: 0,
      window: 0,
      cwd: '',
    },
    task: 'Find it',
    effort: '',
    feed: ['uFind it', 'aFound it.'],
    answer: '',
    cwd: '/work',
    savedAt: 12,
  })
})

test('a short conversation is pushed down to stand above the field', () => {
  expect(textRows('one line', 40)).toBe(1)
  expect(textRows('a\n\nb', 40)).toBe(3)
  expect(textRows('x'.repeat(81), 40)).toBe(3)

  // Forty rows, fourteen of them the pane's own, ten of talk: the rest is
  // blank above it, less a little held back.
  expect(pushRows(40, 14, 10)).toBe(13)
  // A conversation longer than the room is pushed by nothing.
  expect(pushRows(40, 14, 30)).toBe(0)
  expect(pushRows(10, 14, 0)).toBe(0)
})
