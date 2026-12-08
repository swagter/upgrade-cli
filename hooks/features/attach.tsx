import type { CommandRunResult } from 'claude-code'
import { atom, read, update } from 'claude-code'
import type {
  EngineInterface,
  On,
  PluginOptions,
  PromptDecoration,
} from 'claude-code'

import type { UpgradePackAttachment } from '../../types'
import {
  C,
  fileSize,
  flagOption,
  isChord,
  keyLabel,
  numberOption,
  parseChord,
  textOption,
  oneLine,
} from '../lib/format'
import { isShorteningAll, isTaggingLinks, setPrefs } from '../lib/prefs'
import {
  getAccent,
  getButtonInk,
  getButtonTint,
  getTint,
  hasFineGlyphs,
} from '../lib/look'
import {
  baseName,
  clipboardFiles,
  getMachine,
  grabClipboard,
  pickFiles,
  pixelGrid,
} from '../lib/os'
import {
  hasLink,
  linkNote,
  linkTail,
  openTag,
  settleEdit,
  tagLinks,
  tagNear,
  tagPasted,
  tagSpans,
} from '../lib/links'
import { isPicture, THUMB_SIDE, thumbRows } from '../lib/thumb'
import { agentsKey, openAgents } from './agents'
import {
  isTurnRunning,
  runInstant,
  typedCommand,
  workingSeen,
} from './instant'
import { hasDraft, setTyping } from './look'
import { dictate } from './mic'
import { openMenu } from './menu'

// The scan follows a state value only from the file that declares it, so
// each file that reads one declares it, the same way everywhere.
const attachments = atom(
  { plugin: '1up', key: 'attachments' } as const,
  [],
  { shape: 'files-1' },
)

const links = atom({ plugin: '1up', key: 'links' } as const, [], {
  shape: 'links-1',
})

// True while the mic listens; the mic button then carries a pause mark.
const listening = atom(
  { plugin: '1up', key: 'listening' } as const,
  '',
  { shape: 'listening-2' },
)

// Two upright bars with a cell between: block elements, which the terminal
// draws itself, so they stand the same in any font.
const PAUSE_FACE = '\u2590 \u258c'

export type Limits = { maxFiles: number; maxMb: number }

// Where this session's waiting files are kept besides the session's own
// state: under the session's id, so no other session of the person's takes
// them for its own.
async function filesKey($: EngineInterface): Promise<string> {
  return `attachments:${await $.session.id()}`
}

// Changes the list of waiting files, and keeps a copy of it. Files wait
// until they are sent or taken off: a task that ends, the mod loading anew
// or the session's state being dropped loses none of them.
async function setFiles(
  $: EngineInterface,
  change: (list: UpgradePackAttachment[]) => UpgradePackAttachment[],
): Promise<void> {
  let kept: UpgradePackAttachment[] = []

  await update($, attachments, list => {
    kept = change(list)

    return kept
  })

  const key = await filesKey($).catch(() => undefined)

  if (key === undefined) {
    return
  }

  await (kept.length === 0 ? $.store.delete(key) : $.store.set(key, kept)).catch(
    () => undefined,
  )
}

// What a kept list holds that is still a file to send.
export const keptFiles = (stored: unknown): UpgradePackAttachment[] =>
  (Array.isArray(stored) ? stored : []).flatMap((one: unknown) => {
    if (typeof one !== 'object' || one === null) {
      return []
    }

    const { path, name, size, thumb } = one as Record<string, unknown>

    return typeof path === 'string' &&
      typeof name === 'string' &&
      typeof size === 'number'
      ? [{ path, name, size, ...(typeof thumb === 'string' ? { thumb } : {}) }]
      : []
  })

// Puts the kept files back where the session holds none: after the mod
// loaded anew, or a session went on. Files gone from disk are left out.
async function restoreFiles($: EngineInterface): Promise<void> {
  if ((await read($, attachments)).length > 0) {
    return
  }

  const kept = keptFiles(await $.store.get(await filesKey($)))
  const there: UpgradePackAttachment[] = []

  for (const file of kept) {
    if (await $.fs.exists(file.path).catch(() => false)) {
      there.push(file)
    }
  }

  if (there.length > 0) {
    await update($, attachments, () => there)
  }
}

// The agents button: how many agent tabs there are, and its light.
const agentsBadge = atom(
  { plugin: '1up', key: 'agentsBadge' } as const,
  { tabs: 0, light: '' },
  { shape: 'badge-1' },
)

// How many files wait to be sent, as the band last drew them: a key has to
// be answered at once, with no time to ask.
let waiting = 0
// True while this mod sends the files itself, so its own submit hook leaves
// that message as written.
let isSendingFiles = false

// Sends the attached files as a message of their own: Enter in an empty box.
async function sendFiles($: EngineInterface): Promise<void> {
  const files = await read($, attachments)

  if (files.length === 0 || isSendingFiles) {
    return
  }

  const names = files.map(file => file.name).join(', ')
  const list = files
    .map(file => `- ${file.path} (${fileSize(file.size)})`)
    .join('\n')

  isSendingFiles = true

  try {
    await $.prompt.submit({
      text: `[attached: ${names}]\n\nThese files are the message: read each one with the Read tool before answering.\n${list}`,
      asUser: true,
    })
    await setFiles($, () => [])
  } finally {
    isSendingFiles = false
  }
}

const limitsOf = (options: PluginOptions): Limits => ({
  maxFiles: Math.round(numberOption(options, 'maxFiles', 20)),
  maxMb: numberOption(options, 'maxFileMb', 30),
})

const ABSOLUTE = /^(?:[A-Za-z]:[\\/]|\\\\|\/|~[\\/])/

// Reads a paste as file paths: one to a line or several quoted on a line, as
// a terminal writes dropped files. Anything else is no list of paths.
export const parsePaths = (text: string, isWindows: boolean): string[] => {
  const found: string[] = []

  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()

    if (trimmed === '') {
      continue
    }

    const tokens = [...trimmed.matchAll(/"([^"]+)"|'([^']+)'|((?:\\ |\S)+)/g)]
      .map(match => match[1] ?? match[2] ?? match[3] ?? '')
      .map(token => (isWindows ? token : token.replace(/\\(.)/g, '$1')))
    const whole = trimmed.replace(/^["']|["']$/g, '')

    if (tokens.length > 0 && tokens.every(token => ABSOLUTE.test(token))) {
      found.push(...tokens)
    } else if (ABSOLUTE.test(whole)) {
      found.push(whole)
    } else {
      return []
    }
  }

  return found
}

const expandHome = (path: string, home: string): string =>
  /^~[\\/]/.test(path) && home !== '' ? `${home}${path.slice(1)}` : path

// Gives each picture just attached its preview, one at a time.
async function addPreviews(
  $: EngineInterface,
  files: readonly UpgradePackAttachment[],
): Promise<void> {
  for (const file of files.filter(one => isPicture(one.name))) {
    const thumb = await pixelGrid($, file.path, THUMB_SIDE).catch(() => null)

    if (thumb !== null) {
      await setFiles($, list =>
        list.map(one => (one.path === file.path ? { ...one, thumb } : one)),
      )
    }
  }
}

// Adds files to the next message, within the limits, and says what it did.
async function addFiles(
  $: EngineInterface,
  paths: readonly string[],
  limits: Limits,
): Promise<string> {
  const { home } = await getMachine($)
  const current = await read($, attachments)
  const added: UpgradePackAttachment[] = []
  const skipped: string[] = []

  for (const raw of paths) {
    const path = expandHome(raw.trim(), home)
    const isKnown = [...current, ...added].some(file => file.path === path)

    if (path === '' || isKnown) {
      continue
    }

    const stat = await $.fs.stat(path).catch(() => undefined)

    if (stat === undefined || stat.kind !== 'file') {
      skipped.push(`${baseName(path)} is not a file`)
    } else if (stat.size > limits.maxMb * 1_048_576) {
      skipped.push(`${baseName(path)} is over ${limits.maxMb} MB`)
    } else if (current.length + added.length >= limits.maxFiles) {
      skipped.push(`${baseName(path)} is past the ${limits.maxFiles} file limit`)
    } else {
      added.push({ path, name: baseName(path), size: stat.size })
    }
  }

  if (added.length > 0) {
    await setFiles($, list => [...list, ...added])
    // The previews come after: reading a picture takes a moment.
    void addPreviews($, added).catch(() => undefined)
  }

  const said = [
    added.length > 0
      ? `Attached ${added.length} file${added.length === 1 ? '' : 's'}`
      : '',
    skipped.length > 0 ? `Left out: ${skipped.join(', ')}` : '',
  ]
    .filter(part => part !== '')
    .join('. ')

  return said === '' ? 'Nothing new to attach.' : `${said}.`
}

// Opens the file picker and attaches what the person chose.
async function pickAndAttach(
  $: EngineInterface,
  limits: Limits,
): Promise<string> {
  const picked = await pickFiles($, 'Attach files').catch(() => [])

  if (picked.length === 0) {
    return 'No files chosen.'
  }

  const said = await addFiles($, picked, limits)

  $.ui.toast(said)

  return said
}

// Attaches what the clipboard holds: a copied picture, or copied files.
async function pasteAndAttach(
  $: EngineInterface,
  limits: Limits,
): Promise<string> {
  const stamp = String(await $.clock.now()).replace(/\D/g, '')
  const found = await clipboardFiles($, stamp).catch(() => [])
  const said =
    found.length === 0
      ? 'No picture on the clipboard. Copy one first, such as with Copy image in a browser.'
      : await addFiles($, found, limits)

  $.ui.toast(said)

  return said
}

// A file's name cut to fit beside the previews, its ending kept.
const shortName = (name: string): string =>
  name.length <= 40 ? name : `${name.slice(0, 28)}…${name.slice(-11)}`

// True on Windows, where a terminal can be set to hand ctrl+v on as a key:
// found out as the session starts, since a key is answered at once.
let pastesByKey = false

// When an arrow key last moved the caret, in the clock's milliseconds: a
// move no key made right after one is more arrow keys, not a press.
let lastArrowAt = 0

// The tag a paste last made, and when: the next piece of that paste, if it
// came in pieces, is the rest of the tag's link.
let pasted: { index: number; at: number } | undefined

// Paints the link tags as chips: a marker and a tint, and nothing after.
const paintTags = (
  text: string,
  known: readonly string[],
): PromptDecoration[] =>
  tagSpans(text, known).flatMap(span => [
    { start: span.start, end: span.start, virtualText: '◆ ', color: C.blue },
    {
      start: span.start,
      end: span.end,
      color: C.blue,
      backgroundColor: getTint(),
    },
  ])

// Whether a draft is a slash command's line. A command takes its words as
// they are typed, so a link stays whole there.
const isCommandLine = (text: string): boolean =>
  text.trimStart().startsWith('/')

// Opens the tag at the caret back into its link: the shortcut's own way to
// what a press on the tag does.
async function expandTag($: EngineInterface): Promise<void> {
  const box = await $.prompt.read()
  const known = await read($, links)
  const span = tagNear(box, known)

  if (span === undefined) {
    $.ui.toast('No link tag in the prompt to open.')

    return
  }

  const opened = openTag(box.text, span, known)

  await $.prompt.fill({
    text: opened.text,
    mode: 'replace',
    cursor: opened.cursor,
    decorations: [
      ...paintPlaceholders(opened.text),
      ...paintTags(opened.text, known),
    ],
  })
}

// Ctrl+v, where the terminal hands the key on: a copied picture or copied
// files are attached, and text goes into the draft where the caret is, a
// Figma link in it as its tag.
async function pasteClipboard(
  $: EngineInterface,
  limits: Limits,
): Promise<void> {
  const stamp = String(await $.clock.now()).replace(/\D/g, '')
  // One reading for both: a paste waits on nothing else.
  const { files: found, text } = await grabClipboard($, stamp).catch(() => ({
    files: [],
    text: '',
  }))

  if (found.length > 0) {
    $.ui.toast(await addFiles($, found, limits))

    return
  }

  if (text === '') {
    return
  }

  if (!isTaggingLinks() || !hasLink(text, isShorteningAll())) {
    await $.prompt.fill({ text, mode: 'insert' })

    return
  }

  const box = await $.prompt.read().catch(() => ({ text: '', cursor: 0 }))

  if (isCommandLine(box.text)) {
    await $.prompt.fill({ text, mode: 'insert' })

    return
  }

  const tagged = tagLinks(text, await read($, links), isShorteningAll())

  await update($, links, () => tagged.links)

  const filled = await $.prompt.fill({ text: tagged.text, mode: 'insert' })

  if (filled.isFilled) {
    await $.prompt.paint({
      text: filled.text,
      decorations: [
        ...paintPlaceholders(filled.text),
        ...paintTags(filled.text, tagged.links),
      ],
    })
  }
}

const PLACEHOLDER =
  /\[(?:Pasted text #\d+(?: \+\d+ lines)?|Image #\d+|\.\.\.Truncated text #\d+[^\]\n]*)\]/g

// Paints the prompt's paste placeholders as chips: a marker and a tint.
const paintPlaceholders = (text: string): PromptDecoration[] => {
  const runs: PromptDecoration[] = []

  for (const match of text.matchAll(PLACEHOLDER)) {
    const start = match.index
    const end = start + match[0].length

    runs.push({ start, end: start, virtualText: '▪ ', color: C.blue })
    runs.push({ start, end, color: C.blue, backgroundColor: getTint() })
  }

  return runs
}

export async function startAttach($: EngineInterface): Promise<void> {
  await $.command.register({
    name: 'attach',
    description: 'Attach files to your next message',
    argumentHint: '[paths | paste | clear]',
    immediate: true,
  })

  await $.command.register({
    name: 'shorten',
    description: 'Which pasted links show as short tags: Figma, all or none',
    argumentHint: '[figma | all | off]',
    immediate: true,
  })

  pastesByKey = (await getMachine($)).platform === 'windows'
  await restoreFiles($).catch(() => undefined)
}

// /shorten, run by the command or by Enter on it while a turn is under way.
async function runShorten(
  $: EngineInterface,
  args: string,
): Promise<CommandRunResult> {
  const wanted = args.trim().toLowerCase()
  const mode =
    wanted === 'all' || wanted === 'on'
      ? 'all'
      : wanted === 'figma'
        ? 'figma'
        : wanted === 'off'
          ? 'off'
          : undefined

  if (mode === undefined) {
    const isOpen = await openMenu($, 'controls').catch(() => false)

    return isOpen
      ? {}
      : {
          text: 'Use /shorten figma, /shorten all or /shorten off.',
          isTextDisplayOnly: true,
        }
  }

  await setPrefs($, { links: mode })

  return {
    text:
      mode === 'all'
        ? 'Link tags: every link. A pasted link shows as a tag named after its site, such as [github1]; Claude still gets the full link.'
        : mode === 'figma'
          ? 'Link tags: Figma links only. Other links are pasted in full.'
          : 'Link tags: off. Every link is pasted in full.',
    isTextDisplayOnly: true,
  }
}

// /attach, the same way.
async function runAttach(
  $: EngineInterface,
  typed: string,
  limits: Limits,
): Promise<CommandRunResult> {
  const args = typed.trim()

  if (args === 'clear') {
    await setFiles($, () => [])

    return { text: 'Attachments cleared.', isTextDisplayOnly: true }
  }

  if (args === '') {
    return { text: await pickAndAttach($, limits), isTextDisplayOnly: true }
  }

  if (args === 'paste') {
    return { text: await pasteAndAttach($, limits), isTextDisplayOnly: true }
  }

  const { platform } = await getMachine($)
  const paths = parsePaths(args, platform === 'windows')

  return {
    text: await addFiles($, paths.length > 0 ? paths : [args], limits),
    isTextDisplayOnly: true,
  }
}

// What the prompt box was last seen to hold.
let draft = ''

// Enter was taken for a command in the box: the box is read, emptied and
// the command run. Should the box hold something else after all, it is left
// as it is and the next Enter is Claude Code's own.
async function takeCommand(
  $: EngineInterface,
  options: PluginOptions,
  limits: Limits,
): Promise<void> {
  const box = await $.prompt.read()
  const typed = typedCommand(box.text)

  draft = box.text

  if (typed === undefined) {
    return
  }

  draft = ''
  await $.prompt.fill({ text: '', mode: 'replace' })
  setTyping($, false)
  await runNow($, options, limits, typed.name, typed.args)
}

// A command run from the prompt while a turn is under way: with no place
// in the transcript to print to, what it has to say is a toast.
async function runNow(
  $: EngineInterface,
  options: PluginOptions,
  limits: Limits,
  name: string,
  args: string,
): Promise<void> {
  const answer =
    name === 'attach'
      ? await runAttach($, args, limits)
      : name === 'shorten'
        ? await runShorten($, args)
        : await runInstant($, options, name, args)
  const text = answer?.text ?? ''

  if (text !== '') {
    const line = oneLine(text)

    $.ui.toast(line.length > 1900 ? `${line.slice(0, 1900)}…` : line, {
      timeoutMs: 12_000,
    })
  }
}

export const registerAttach = (on: On, options: PluginOptions): void => {
  const limits = limitsOf(options)
  const hasButtons = flagOption(options, 'band', true)
  const hidesWhenAway = flagOption(options, 'hideWhenAway', true)
  const hasPasteChips = flagOption(options, 'pasteChips', true)
  const expandChord = parseChord(textOption(options, 'expandKey', 'alt+e'))
  const attachKey = textOption(options, 'attachKey', 'alt+a')
  const micKey = textOption(options, 'micKey', 'alt+d')
  const micSymbol = textOption(options, 'micSymbol', '●')
  // An emoji takes two cells, so it gets one blank less after it.
  const micFace = [...micSymbol].some(
    one => (one.codePointAt(0) ?? 0) >= 0x1f000,
  )
    ? `${micSymbol} `
    : ` ${micSymbol} `
  const attachChord = parseChord(attachKey)
  const imageChord = parseChord(textOption(options, 'imageKey', 'alt+i'))
  const micChord = parseChord(micKey)

  // `/shorten` chooses which pasted links show as short tags: Figma's, as
  // installed, every link, or none. Bare, it opens the menu, where the
  // choice is a press.
  on('command.run', { command: 'shorten' }, ($, e) => runShorten($, e.args))

  on('command.run', { command: 'attach' }, ($, e) => runAttach($, e.args, limits))

  // The shortcuts answer at once and do their work after: a key waits 50 ms.
  if (attachChord !== undefined) {
    on('ui.key', { component: 'Prompt', key: attachChord.key }, ($, e, next) => {
      if (!isChord(e, attachChord)) {
        return next(e)
      }

      void pickAndAttach($, limits).catch(() => undefined)

      return {}
    })
  }

  if (imageChord !== undefined) {
    on('ui.key', { component: 'Prompt', key: imageChord.key }, ($, e, next) => {
      if (!isChord(e, imageChord)) {
        return next(e)
      }

      void pasteAndAttach($, limits).catch(() => undefined)

      return {}
    })
  }

  if (micChord !== undefined) {
    on('ui.key', { component: 'Prompt', key: micChord.key }, ($, e, next) => {
      if (!isChord(e, micChord)) {
        return next(e)
      }

      void dictate($, options).catch(() => undefined)

      return {}
    })
  }

  // Ctrl+v, on Windows. Windows Terminal keeps that key for its own paste,
  // which sends nothing for a picture; set to hand the key on, it reaches
  // here. Elsewhere the key is Claude Code's own picture paste.
  on('ui.key', { component: 'Prompt', key: 'v' }, ($, e, next) => {
    const isCtrlV = e.ctrl === true && e.shift !== true && e.meta !== true

    if (!isCtrlV || !pastesByKey) {
      return next(e)
    }

    void pasteClipboard($, limits).catch(() => undefined)

    return {}
  })

  if (expandChord !== undefined) {
    on('ui.key', { component: 'Prompt', key: expandChord.key }, ($, e, next) => {
      if (!isChord(e, expandChord)) {
        return next(e)
      }

      void expandTag($).catch(() => undefined)

      return {}
    })
  }

  // Enter in an empty box sends the attached files by themselves. With a
  // draft in the box, or nothing attached, the key is Claude Code's own.
  on('ui.key', { component: 'Prompt', key: 'return' }, ($, e, next) => {
    const isPlain = e.ctrl !== true && e.shift !== true && e.meta !== true
    const usual = () => {
      if (!isPlain || hasDraft() || waiting === 0) {
        return next(e)
      }

      void sendFiles($).catch(() => undefined)

      return {}
    }

    // While Claude works, one of this mod's commands is run here and now:
    // submitted, it would wait in the queue for the turn to end. A key has
    // 50 ms to be answered, so the box is judged by what was last seen of it
    // and read for certain afterwards.
    const typed =
      isPlain && isTurnRunning() ? typedCommand(draft) : undefined

    if (typed === undefined) {
      return usual()
    }

    void takeCommand($, options, limits).catch(() => undefined)

    return {}
  })

  // The buttons beside the prompt post here when they are clicked.
  on('ui.message', async ($, e, next) => {
    const action =
      typeof e.data === 'object' && e.data !== null && 'action' in e.data
        ? e.data.action
        : undefined

    if (action === 'attach') {
      await pickAndAttach($, limits)
    } else if (action === 'mic') {
      await dictate($, options)
    } else if (action === 'agents') {
      await agentsKey($, e.data)
    }

    return next(e)
  })

  on('prompt.edit', async ($, e, next) => {
    const isPaste = e.key === undefined && e.inputText.length > 2

    // A paste of file paths becomes chips, and nothing of it lands.
    if (hasPasteChips && isPaste && e.inputText.length < 8000) {
      const { platform } = await getMachine($)
      const paths = parsePaths(e.inputText, platform === 'windows')
      const stats = await Promise.all(
        paths.map(path => $.fs.stat(path).catch(() => undefined)),
      )

      if (paths.length > 0 && stats.every(stat => stat?.kind === 'file')) {
        $.ui.toast(await addFiles($, paths, limits))

        return { text: e.text, cursor: e.cursor }
      }
    }

    if (!isTaggingLinks()) {
      const box = await next(e)

      draft = box.text
      setTyping($, box.text !== '')

      return hasPasteChips
        ? {
            ...box,
            decorations: [
              ...(box.decorations ?? []),
              ...paintPlaceholders(box.text),
            ],
          }
        : box
    }

    let known = await read($, links).catch(() => [])
    let edit = e
    const now = await $.clock.now()
    const isPut = e.key === undefined && e.inputText !== ''
    const isTagging = isPut && !isCommandLine(e.text)

    // A long paste can come in pieces. The piece that follows the one that
    // became a tag is the rest of that tag's link: it joins the link, and
    // none of it lands in the box.
    if (isTagging && pasted !== undefined && now - pasted.at < 1000) {
      const { index } = pasted
      const isBehindTag = tagSpans(e.text, known).some(
        span => span.index === index && span.end === e.start,
      )
      const tail = isBehindTag ? linkTail(e.inputText) : ''

      if (tail !== '') {
        known = known.map((link, at) => (at === index ? `${link}${tail}` : link))
        await update($, links, () => known)
        edit = { ...e, inputText: e.inputText.slice(tail.length) }
        pasted = { index, at: now }
      }
    }

    const isArrow =
      e.key !== undefined &&
      ['left', 'right', 'up', 'down', 'home', 'end'].includes(e.key.key)
    const box = await next(edit)
    // A tag is one piece: deleted whole, stepped over, opened by a press.
    let settled = settleEdit(
      {
        text: e.text,
        cursor: e.cursor,
        start: e.start,
        end: e.end,
        inputText: edit.inputText,
        key: e.key?.key,
        isPress: now - lastArrowAt > 250,
      },
      { text: box.text, cursor: box.cursor },
      known,
    )

    if (isArrow) {
      lastArrowAt = now
    }

    // A link the paste brought, or finished, becomes its tag.
    if (
      isTagging &&
      edit.inputText !== '' &&
      hasLink(settled.text, isShorteningAll())
    ) {
      const tagged = tagPasted(
        settled,
        e.start,
        e.start + edit.inputText.length,
        known,
        isShorteningAll(),
      )

      if (tagged.text !== settled.text) {
        // A link this paste added, the caret right behind its tag, is the
        // one a next piece would go on. A link met before is whole already.
        const last = tagSpans(tagged.text, tagged.links).find(
          span => span.end === tagged.cursor,
        )

        pasted =
          last !== undefined && last.index >= known.length
            ? { index: last.index, at: now }
            : undefined
        known = tagged.links
        await update($, links, () => tagged.links)
        settled = { text: tagged.text, cursor: tagged.cursor }
      }
    }

    draft = settled.text
    setTyping($, settled.text !== '')

    return {
      ...box,
      ...settled,
      decorations: [
        // Runs painted for a text this hook then changed no longer fit it.
        ...(settled.text === box.text ? (box.decorations ?? []) : []),
        ...(hasPasteChips ? paintPlaceholders(settled.text) : []),
        ...paintTags(settled.text, known),
      ],
    }
  })

  on('prompt.submit', async ($, e, next) => {
    // The person's own line has left the box.
    if (e.origin.kind === 'composer') {
      draft = ''
    }

    const files = await read($, attachments).catch(() => [])
    const isComposed = e.origin.kind === 'composer' && e.isMeta !== true
    const isTyped = isComposed && e.command === undefined
    const hasFiles = isTyped && files.length > 0 && !isSendingFiles
    // The links the message names by tag go to the model beside it; the
    // message itself keeps the tags, so the transcript stays as readable.
    const note =
      isTaggingLinks() && isComposed
        ? linkNote(e.text, await read($, links).catch(() => []))
        : ''

    if (!hasFiles && note === '') {
      return next(e)
    }

    const context = [...(e.context ?? []), ...(note === '' ? [] : [note])]

    if (!hasFiles) {
      return next({ ...e, context })
    }

    const names = files.map(file => file.name).join(', ')
    const list = files
      .map(file => `- ${file.path} (${fileSize(file.size)})`)
      .join('\n')
    const attached = `The user attached ${files.length} file${files.length === 1 ? '' : 's'} to this message. They are part of the request: read each one with the Read tool before answering.\n${list}`
    const entered = await next({
      ...e,
      text: `${e.text}\n\n[attached: ${names}]`,
      context: [...context, attached],
    })

    if (entered.drop === undefined) {
      await setFiles($, () => []).catch(() => undefined)
    }

    return entered
  })

  // The line under the prompt. While another window has the focus its hint
  // is emptied; the permission mode ahead of it is Claude Code's own and
  // stays. Outside the fullscreen layout, where the terminal passes no clicks
  // on, the two controls are written into the line with their shortcuts; in
  // it they are buttons, in the band below.
  on('ui.render', { component: 'PromptHint' }, async ($, e, next) => {
    if (e.surface !== 'terminal') {
      return next(e)
    }

    // Read while drawing, so a change of focus draws the line again.
    const focus = await $.state
      .get({ plugin: 'engine', key: 'focus' })
      .catch(() => undefined)

    if (hidesWhenAway && focus?.value === 'blurred') {
      return next({ ...e, props: { ...e.props, hint: '', tail: undefined } })
    }

    if (!hasButtons || e.viewport?.isFullscreen === true) {
      return next(e)
    }

    const files = await read($, attachments).catch(() => [])
    const plus = files.length > 0 ? `+${files.length}` : '+'
    const controls = `${plus} ${keyLabel(attachKey)} · ● ${keyLabel(micKey)}`

    return next({
      ...e,
      props: {
        ...e.props,
        tail:
          e.props.tail === undefined
            ? ` · ${controls}`
            : `${e.props.tail} · ${controls}`,
      },
    })
  })

  // The row above the input, starting at its left end: the two buttons, then
  // a chip for each attached file. The row is there in the fullscreen layout
  // while the window has the focus; away from it only the chips stay.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    workingSeen(e.props.isWorking)

    const files = await read($, attachments)
    // Read while drawing, so the mic button changes as listening starts
    // and ends.
    const mic = await read($, listening).catch(() => '')
    // Read while drawing, so the agents button comes, goes and changes its
    // light as the agents do.
    const agentTabs = await read($, agentsBadge).catch(() => ({
      tabs: 0,
      light: '',
    }))

    waiting = files.length

    // Read while drawing, so a change of focus draws the row again.
    const focus = await $.state
      .get({ plugin: 'engine', key: 'focus' })
      .catch(() => undefined)
    const isAway = hidesWhenAway && focus?.value === 'blurred'
    const hasRow =
      hasButtons &&
      !isAway &&
      e.surface === 'terminal' &&
      e.viewport?.isFullscreen === true

    if (e.props.hasSurvey || (!hasRow && files.length === 0)) {
      return next(e)
    }

    const { Box, Button, Text } = $.ui.resolve(e)
    const tint = getTint()
    const grey = getButtonTint()

    const isFine = hasFineGlyphs()
    const hasPreview = files.some(file => file.thumb !== undefined)
    // A preview is three rows tall. Beside one, the buttons and the chips
    // are set down two rows with blank rows of their own, so they stand on
    // the bottom row, next to the input, whatever the row's own alignment
    // comes to on a surface.
    const lift = hasPreview ? 2 : 0

    const ink = getButtonInk()
    const isThumb = (at: number): boolean => files[at]?.thumb !== undefined
    // The room before the file at a place in the row: none between two
    // pictures, which keep a sliver of their own, and a cell before the rest.
    const roomBefore = (at: number): number =>
      at === 0 ? (hasRow ? 1 : 0) : isThumb(at) && isThumb(at - 1) ? 0 : 1

    // One control: a button three cells wide, and a cell at each side that
    // carries its grey out to an eighth of a cell from the edge. Two controls
    // side by side are then a quarter of a cell apart, the slightest gap a
    // terminal draws, with the symbol in the middle.
    //
    // The side cells are no part of the button: under the pointer the
    // terminal swaps a button's two colors, which would turn them inside out.
    // They share its hover group and take its color while it is lit.
    const control = (
      key: string,
      label: string,
      face: string,
      color: string,
      onPress: () => void,
      // A dot ahead of the face, in this color: the face's own blank is
      // the room between the two.
      light?: string,
    ) => [
      <Text color={grey} inverse hover={{ scope: key, color }}>
        ▏
      </Text>,
      <Button
        key={key}
        plain
        label={label}
        hover={{ scope: key, inverse: true }}
        onPress={onPress}
      >
        {light !== undefined && (
          <Text color={light} backgroundColor={grey}>
            ●
          </Text>
        )}
        <Text color={color} backgroundColor={grey}>
          {face}
        </Text>
      </Button>,
      <Text color={grey} hover={{ scope: key, color }}>
        ▉
      </Text>,
    ]

    // A blank row above sets the controls apart from the transcript, so they
    // read as part of the input under them. A picture's preview is three
    // rows tall and takes that row too. The row between all this and the
    // input is Claude Code's own, and no tree here can take it away.
    //
    // A press has ten seconds and a file picker can stay open longer, so
    // each press starts its work and answers at once.
    return (
      <Box
        flexDirection="row"
        flexWrap="wrap"
        alignItems="flex-end"
        paddingTop={hasRow && !hasPreview ? 1 : 0}
      >
        {hasRow && (
          <Box flexDirection="row" paddingTop={lift}>
            {control('attach', 'attach files', ' + ', ink, () => {
              void pickAndAttach($, limits).catch(() => undefined)
            })}
            {control(
              'mic',
              // Warming up: a hollow mark, grey. Ready: the pause mark,
              // green, and only then is what is said heard.
              mic === 'starting'
                ? 'mic warming up'
                : mic === 'ready'
                  ? 'stop listening'
                  : 'dictate',
              mic === 'starting' ? ' ◌ ' : mic === 'ready' ? PAUSE_FACE : micFace,
              mic === 'starting' ? ink : mic === 'ready' ? C.green : getAccent(),
              () => {
                void dictate($, options).catch(() => undefined)
              },
            )}
            {control('menu', 'menu and guide', ' ? ', ink, () => {
              void openMenu($, 'controls').catch(() => undefined)
            })}
            {/* Next to it while there are agent tabs: green while one works,
                yellow where one has news, no light when all is seen. */}
            {agentTabs.tabs > 0 &&
              control(
                'agents',
                agentTabs.light === 'attention'
                  ? 'agents: one needs a look'
                  : agentTabs.light === 'working'
                    ? 'agents at work'
                    : 'agents',
                ` ${isFine ? '◫' : '≡'} `,
                ink,
                () => {
                  void openAgents($).catch(() => undefined)
                },
                agentTabs.light === 'attention'
                  ? C.yellow
                  : agentTabs.light === 'working'
                    ? C.green
                    : undefined,
              )}
          </Box>
        )}
        {files.map((file, at) =>
          file.thumb === undefined ? (
            <Box flexDirection="row" paddingTop={lift} marginLeft={roomBefore(at)}>
              <Button
                key={`remove:${file.path}`}
                plain
                onPress={() =>
                  setFiles($, list =>
                    list.filter(one => one.path !== file.path),
                  )
                }
              >
                <Text color={C.blue} backgroundColor={tint}>
                  {` ▪ ${file.name} `}
                </Text>
                <Text dimColor backgroundColor={tint}>
                  {`${fileSize(file.size)} ✕ `}
                </Text>
              </Button>
            </Box>
          ) : (
            // A picture's preview. Its Box is a hover scope: while the pointer
            // is over the picture, a cross shows in its top right corner, and
            // a press on the cross takes the picture off. It heats a hover
            // group too, which shows the picture's name at the end of the row.
            <Box
              key={`preview:${file.path}`}
              flexDirection="column"
              marginLeft={roomBefore(at)}
              hover={{ scope: `picture-${at}` }}
            >
              {thumbRows(file.thumb, isFine, isThumb(at + 1)).map(cells => (
                <Box flexDirection="row">
                  {cells.map(cell => (
                    <Text
                      color={cell.color}
                      backgroundColor={cell.backgroundColor}
                    >
                      {cell.glyph}
                    </Text>
                  ))}
                </Box>
              ))}
              <Box
                position="absolute"
                top={0}
                right={0}
                display="none"
                hover={{ display: 'flex' }}
              >
                <Button
                  key={`remove:${file.path}`}
                  plain
                  label={`remove ${file.name}`}
                  onPress={() =>
                    setFiles($, list =>
                      list.filter(one => one.path !== file.path),
                    )
                  }
                >
                  <Text color="#FFFFFF" backgroundColor="#141413">
                    ✕
                  </Text>
                </Button>
              </Box>
            </Box>
          ),
        )}
        {files.map((file, at) =>
          file.thumb === undefined ? null : (
            // The name of the picture under the pointer, after the last file
            // in the row, where showing it moves nothing.
            <Box
              display="none"
              marginLeft={1}
              hover={{ scope: `picture-${at}`, display: 'flex' }}
            >
              <Text color={C.blue}>{shortName(file.name)}</Text>
              <Text dimColor>{` ${fileSize(file.size)}`}</Text>
            </Box>
          ),
        )}
      </Box>
    )
  })
}
