// Links in the prompt box, shown as short tags: `[figma1]` in place of a
// link a line long. The tag is what the draft holds; the link it stands for
// is kept beside it and handed to the model when the message is sent.
//
// Figma links are always tagged. With shortening on for every link
// (`/shorten`), any other link is too, under its site's name: `[github1]`.

// A link runs to the next blank. Brackets are part of it: a file named
// `Playground (Community)` has them in its address, ahead of the `?`.
const LINK = /https?:\/\/[^\s<>"`\]]+/gi
const TAG = /\[[a-z]+\d+\]/g

export type TagSpan = { start: number; end: number; index: number }
export type Box = { text: string; cursor: number }

// A link as found, less what belongs to the sentence around it: a full stop
// or comma behind it, and a closing bracket that nothing in it opens.
export const trimLink = (found: string): string => {
  let link = found

  for (;;) {
    const less = link.replace(/[.,;:!?'"]+$/, '')
    const opens = less.split('(').length
    const closes = less.split(')').length
    const next = less.endsWith(')') && closes > opens ? less.slice(0, -1) : less

    if (next === link) {
      return link
    }

    link = next
  }
}

const hostOf = (link: string): string =>
  /^https?:\/\/([^/?#:]+)/i.exec(link)?.[1]?.toLowerCase() ?? ''

const isFigma = (link: string): boolean =>
  /(?:^|\.)figma\.com$/.test(hostOf(link))

// Endings a site's own name stands ahead of, as in `example.co.uk`.
const ENDINGS = new Set(['co', 'com', 'org', 'net', 'ac', 'gov', 'edu'])

// The word a link's tag carries: `figma`, else the site's name in letters
// (`github` for `gist.github.com`), else `link` where the host has none.
export const labelOf = (link: string): string => {
  if (isFigma(link)) {
    return 'figma'
  }

  const names = hostOf(link).split('.').filter(name => name !== '')
  let at = names.length - 2

  if (at >= 1 && ENDINGS.has(names[at] ?? '')) {
    at -= 1
  }

  const name = (names[Math.max(0, at)] ?? '').replace(/[^a-z]/g, '').slice(0, 12)

  return name === '' || name === 'www' ? 'link' : name
}

// Whether a link is one that gets a tag: a Figma link always, any other
// only while every link is shortened.
const isTagged = (link: string, all: boolean): boolean => all || isFigma(link)

export const hasLink = (text: string, all = false): boolean =>
  [...text.matchAll(LINK)].some(match => isTagged(trimLink(match[0]), all))

// The tag of the link at a place in the list: its word, and its number
// among the links that carry the same word.
const tagOf = (index: number, links: readonly string[]): string => {
  const label = labelOf(links[index] ?? '')
  const number = links
    .slice(0, index + 1)
    .filter(link => labelOf(link) === label).length

  return `[${label}${number}]`
}

// What a link points at. For a Figma link, its file and the frame in it:
// two copies of one frame's link differ in the token Figma adds to every
// copy, and in the file's name once it is renamed, so those are no part of
// it. Any other link is what it is, to the letter.
export const linkKey = (link: string): string => {
  if (!isFigma(link)) {
    return link
  }

  const [address = '', query = ''] = (link.split('#')[0] ?? '').split('?')
  // After the host: the kind of file, its key, and a branch's own key.
  const parts = address.split('/')
  const file = parts[5] === 'branch' && parts[6] ? parts[6] : parts[4]
  const node = /(?:^|&)node-id=([^&]*)/.exec(query)?.[1] ?? ''

  if (file === undefined || file === '') {
    return link
  }

  let frame = node

  try {
    frame = decodeURIComponent(node)
  } catch {
    frame = node
  }

  return `${file}#${frame.replace(/:/g, '-')}`
}

// The place in the list of a link to the same thing; -1 for none.
const placeOf = (link: string, known: readonly string[]): number => {
  const key = linkKey(link)

  return known.findIndex(one => linkKey(one) === key)
}

// Finds a link its place in the list: the one it had where it was met
// before, with the newest copy of the link kept there, else a new one.
const place = (link: string, known: string[]): number => {
  const index = placeOf(link, known)

  if (index === -1) {
    return known.push(link) - 1
  }

  known[index] = link

  return index
}

// Puts a tag in place of each link in a text that gets one. A link met
// before keeps the tag it had; a new one takes the next number. Answers the
// text and the list of links after it.
export const tagLinks = (
  text: string,
  links: readonly string[],
  all = false,
): { text: string; links: string[] } => {
  const known = [...links]
  // First every link finds its place, then the tags are written: a tag's
  // number counts the links ahead of it, which must all be in by then.
  const found = [...text.matchAll(LINK)]
    .map(match => {
      const link = trimLink(match[0])

      return { link, start: match.index, end: match.index + link.length }
    })
    .filter(one => isTagged(one.link, all))
    .map(one => ({ ...one, index: place(one.link, known) }))
  let tagged = text

  for (const one of found.reverse()) {
    tagged = `${tagged.slice(0, one.start)}${tagOf(one.index, known)}${tagged.slice(one.end)}`
  }

  return { text: tagged, links: known }
}

// The start of a text that can go on a link: all of it up to the first
// blank. A long paste can reach the box in pieces, and the piece after the
// one that became a tag is the rest of that link.
export const linkTail = (text: string): string =>
  /^[^\s<>"`\]]+/.exec(text)?.[0] ?? ''

// Tags the links in a box that the text just put in, between `from` and
// `to`, is part of: one wholly inside it, and one whose start was already
// there. The caret keeps its place in the words around them.
export const tagPasted = (
  box: Box,
  from: number,
  to: number,
  links: readonly string[],
  all = false,
): Box & { links: string[] } => {
  const known = [...links]
  let { text, cursor } = box
  const found = [...box.text.matchAll(LINK)]
    .map(match => {
      const link = trimLink(match[0])

      return { link, start: match.index, end: match.index + link.length }
    })
    .filter(one => isTagged(one.link, all) && one.start < to && one.end > from)
    .map(one => ({ ...one, index: place(one.link, known) }))

  // From the last to the first, so the places of those before stay good.
  for (const one of found.reverse()) {
    const tag = tagOf(one.index, known)

    text = `${text.slice(0, one.start)}${tag}${text.slice(one.end)}`

    if (cursor >= one.end) {
      cursor -= one.link.length - tag.length
    } else if (cursor > one.start) {
      cursor = one.start + tag.length
    }
  }

  return { text, cursor, links: known }
}

// Where the tags stand in a text: those that name a link in the list.
export const tagSpans = (text: string, links: readonly string[]): TagSpan[] => {
  if (links.length === 0) {
    return []
  }

  const places = new Map(links.map((_, index) => [tagOf(index, links), index]))
  const spans: TagSpan[] = []

  for (const match of text.matchAll(TAG)) {
    const index = places.get(match[0])

    if (index !== undefined) {
      spans.push({
        start: match.index,
        end: match.index + match[0].length,
        index,
      })
    }
  }

  return spans
}

// Opens one tag into the link it stands for, the caret after the link.
export const openTag = (
  text: string,
  span: TagSpan,
  links: readonly string[],
): Box => {
  const link = links[span.index] ?? ''

  return {
    text: `${text.slice(0, span.start)}${link}${text.slice(span.end)}`,
    cursor: span.start + link.length,
  }
}

// The tag at the caret, else the nearest one before it, else the last.
export const tagNear = (
  box: Box,
  links: readonly string[],
): TagSpan | undefined => {
  const spans = tagSpans(box.text, links)

  return (
    spans.find(span => box.cursor >= span.start && box.cursor <= span.end) ??
    spans.filter(span => span.end <= box.cursor).at(-1) ??
    spans.at(-1)
  )
}

export type Edit = {
  text: string
  cursor: number
  start: number
  end: number
  inputText: string
  // The key that made the edit, where one did.
  key?: string
  // Whether a move no key made is a press of the pointer, not arrow keys
  // that came too fast to be told apart.
  isPress: boolean
}

// What the box holds after an edit, a tag being one piece:
// - a deletion that takes part of a tag takes all of it, as Backspace
//   behind one does;
// - the arrow keys step over a tag, never into it;
// - a press on a tag opens it into its link, to be edited.
export const settleEdit = (
  edit: Edit,
  after: Box,
  links: readonly string[],
): Box => {
  if (edit.inputText !== '') {
    return after
  }

  if (edit.end > edit.start) {
    const cut = tagSpans(edit.text, links).filter(
      span =>
        edit.start < span.end &&
        edit.end > span.start &&
        !(edit.start <= span.start && edit.end >= span.end),
    )

    if (cut.length === 0) {
      return after
    }

    const from = Math.min(edit.start, ...cut.map(span => span.start))
    const to = Math.max(edit.end, ...cut.map(span => span.end))

    return {
      text: `${edit.text.slice(0, from)}${edit.text.slice(to)}`,
      cursor: from,
    }
  }

  if (after.text !== edit.text) {
    return after
  }

  const inside = tagSpans(after.text, links).find(
    span => after.cursor > span.start && after.cursor < span.end,
  )

  if (inside === undefined) {
    return after
  }

  if (edit.key === undefined && edit.isPress) {
    return openTag(after.text, inside, links)
  }

  return {
    text: after.text,
    cursor: after.cursor >= edit.cursor ? inside.end : inside.start,
  }
}

// What the model is told beside a message that names links by tag.
export const linkNote = (text: string, links: readonly string[]): string => {
  const used = [...new Set(tagSpans(text, links).map(span => span.index))]

  if (used.length === 0) {
    return ''
  }

  const list = used
    .map(index => `- ${tagOf(index, links)} = ${links[index] ?? ''}`)
    .join('\n')

  return `The user's message names links by a short tag, shown in place of the link to keep the message readable. Each tag stands for this full link:\n${list}`
}
