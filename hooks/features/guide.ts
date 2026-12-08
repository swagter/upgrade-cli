import type { EngineInterface, PluginOptions } from 'claude-code'

import { keyLabel, numberOption, textOption } from '../lib/format'

// What the pack is called where a person reads it. The mod's own name, the
// one its stored values hang on, stays as it is.
export const NAME = '1UP'
export const TAGLINE = 'power-ups for Claude Code'
const AUTHOR = 'Jorg Cimperman'
export const AUTHOR_LINK = 'https://x.com/jorgcimperman'
// Said once, the first time the mod runs after it is installed: the words,
// and the words with the link after them.
// It names what the person installed, the package, not the label inside.
export const PACKAGE = 'upgrade-cli'
export const THANKS_WORDS = `Thanks for installing ${PACKAGE} by ${AUTHOR}`
export const THANKS = `${THANKS_WORDS} (${AUTHOR_LINK})`

export type GuideKeys = {
  attach: string
  image: string
  mic: string
  expand: string
  menu: string
  maxFiles: number
  maxMb: number
  chimeMinutes: number
}

type Row = readonly [what: string, does: string]
type Section = { title: string; rows: readonly Row[] }

// A shortcut as the guide names it: the key, or nothing where it is off.
const withKey = (lead: string, key: string, rest: string): string =>
  [lead, keyLabel(key), rest].filter(part => part !== '').join(', ')

// Every command and feature, by what a person wants to do.
export const guideSections = (keys: GuideKeys): Section[] => [
  {
    title: 'Attach',
    rows: [
      [
        withKey('+ button', keys.attach, '/attach'),
        `pick files to attach (up to ${keys.maxFiles}, ${keys.maxMb} MB each)`,
      ],
      ['/attach <paths>', 'attach files by path'],
      [
        withKey('ctrl+v', keys.image, '/attach paste'),
        'attach the picture or files on the clipboard',
      ],
      ['paste or drop a file path', 'becomes a chip instead of text'],
      ['hover a picture', 'shows its name and size; the cross takes it off'],
      ['Enter on an empty input', 'sends the attachments by themselves'],
      ['/attach clear', 'drops every attachment'],
    ],
  },
  {
    title: 'Links',
    rows: [
      [
        'paste a Figma link',
        'becomes a tag, [figma1]; Claude gets the full link',
      ],
      ['the same frame again', 'keeps the same tag number'],
      [
        '/shorten [figma | all | off]',
        'which links become tags: Figma, every link, or none',
      ],
      [
        withKey('click a tag', keys.expand, ''),
        'opens it back into its link, to edit',
      ],
      ['Backspace behind a tag', 'removes the whole tag'],
    ],
  },
  {
    title: 'Mic',
    rows: [
      [
        withKey('mic button', keys.mic, '/mic'),
        'dictate; what you say lands in the input',
      ],
      [
        'while it listens',
        'the button shows a pause mark; press it to stop',
      ],
      [
        '/mic switch',
        'choose Claude Code voice (the default), Wispr Flow or System',
      ],
      ['/mic system | wispr | builtin', 'set the service directly'],
      ['/mic setup', 'Wispr Flow step by step, with buttons to the settings'],
    ],
  },
  {
    title: 'Usage',
    rows: [
      [
        'meter under the input',
        'tokens spent, and the 5-hour and week limits',
      ],
      ['hover the meter', 'exact figures and what each one counts'],
      ['/usage-meter', 'the same as a line of text'],
    ],
  },
  {
    title: 'Look',
    rows: [
      ['/look', 'the colors pane, as buttons'],
      ['/look ui orange | blue | purple', 'accent color of the interface'],
      ['/look ui lines', 'dim the prompt lines until you type'],
      ['/look code warm | ocean | violet | default', 'colors of code in replies'],
      ['/look reset', 'back to the defaults'],
      ['/font', 'pick a terminal font, or use your own'],
      ['/font <name> | reset', 'set a font by name, or put the old one back'],
    ],
  },
  {
    title: 'Skills',
    rows: [
      [
        '/skill-manager',
        'every skill and where it lives; import or merge',
      ],
      ['/skill-manager tree', 'the same as text'],
      ['figma skill', 'Claude knows your [figma1] tags and how to work with Figma'],
      ['agentation skill', 'Claude knows the Agentation feedback tool when you name it'],
    ],
  },
  {
    title: 'Agents',
    rows: [
      ['/agents', 'start agents on tasks and watch each in its own tab'],
      ['/agent-tabs', 'the same pane, under a second name'],
      ['left | right', 'in that pane: the tab before, the tab after'],
      ['1-9, n, Enter', 'jump to an agent, the first tab, the field to type in'],
      ['in a tab', 'its conversation, how it stands, a field to write to it; steps fold on a press'],
      ['first tab', 'type a task, Enter starts it; kind, model and effort are the row under it'],
      ['+ and mic', 'beside each field: give the agent files to read, or speak to it'],
      ['mode', 'under the task: how the agent asks for permission; auto unless you change it'],
      ['wheel, PgUp, PgDn', 'scroll what was said in a tab; it is kept until you close the tab'],
      ['↑ and ↓ in a field', 'earlier things you wrote in the pane'],
      ['/ in a field', 'runs that Claude Code command; what it prints shows in the pane'],
      ['button by ?', 'opens the pane while there are tabs: green at work, yellow has news'],
    ],
  },
  {
    title: 'Extras',
    rows: [
      ['mascot', 'beside the working line; on or off in the menu'],
      ['chime', 'a soft sound when a task is done; set in the menu'],
      ['/chime', 'plays the chime'],
      [
        'question dialog',
        'multiple choice, with a text field that takes files',
      ],
      [
        withKey('? button', keys.menu, '/guide'),
        'the menu: every choice as a button, and this guide',
      ],
      ['/guide text', 'this guide as plain text'],
    ],
  },
]

// The guide as text: a heading per section, its rows in two columns.
export const guideText = (keys: GuideKeys): string => {
  const sections = guideSections(keys)
  const wide = Math.max(
    ...sections.flatMap(section => section.rows.map(row => row[0].length)),
  )
  const body = sections.flatMap(section => [
    '',
    `■ ${section.title}`,
    ...section.rows.map(
      ([what, does]) => `  ${what.padEnd(wide)}  ${does}`,
    ),
  ])

  return [
    `${NAME} · ${TAGLINE}`,
    ...body,
    '',
    'The choices are buttons in the menu. The shortcuts are options of the mod: /plugin, then 1up.',
  ].join('\n')
}

export const guideKeys = (options: PluginOptions): GuideKeys => ({
  attach: textOption(options, 'attachKey', 'alt+a'),
  image: textOption(options, 'imageKey', 'alt+i'),
  mic: textOption(options, 'micKey', 'alt+d'),
  expand: textOption(options, 'expandKey', 'alt+e'),
  menu: textOption(options, 'menuKey', 'alt+g'),
  maxFiles: numberOption(options, 'maxFiles', 20),
  maxMb: numberOption(options, 'maxFileMb', 30),
  chimeMinutes: numberOption(options, 'chimeMinutes', 5),
})

// The quick start said after the thanks: the few things worth knowing in
// the first minute, each with the button and the key that does it.
export const quickRows = (keys: GuideKeys): [string, string][] => {
  const or = (button: string, key: string): string =>
    key === '' ? button : `${button} or ${keyLabel(key)}`

  return [
    [or('?', keys.menu), 'the menu, with every setting and the guide'],
    [or('+', keys.attach), 'attach files'],
    ...(keys.image === ''
      ? []
      : ([[keyLabel(keys.image), 'attach a copied picture']] as [string, string][])),
    [or('mic', keys.mic), 'talk instead of typing'],
    ['paste a Figma link', 'it becomes a tag, [figma1]'],
    ['/guide', 'everything else'],
  ]
}

// The same as rows of text, what each does in one column.
export const quickStart = (keys: GuideKeys): string[] => {
  const rows = quickRows(keys)
  const wide = Math.max(...rows.map(row => row[0].length))

  return rows.map(([what, does]) => `${what.padEnd(wide + 2)}${does}`)
}

// The welcome as one line, for a toast: a toast draws no line breaks.
export const welcomeLine = (keys: GuideKeys): string =>
  `${THANKS}. Quick start: ${quickRows(keys)
    .map(([what, does]) => `${what}: ${does}`)
    .join(' · ')}`

export async function startGuide($: EngineInterface): Promise<void> {
  await $.command.register({
    name: 'guide',
    description: `The ${NAME} menu: every choice as a button, and the guide`,
    argumentHint: '[text]',
    immediate: true,
  })
}
