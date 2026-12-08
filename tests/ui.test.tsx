import { expect, mock, test } from 'claude-code/testing'

const BAND = {
  plugin: '1up',
  component: 'AbovePrompt',
  surface: 'terminal',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 4,
    bodyColumns: 80,
    scroll: { offset: 0, bodyRows: 4 },
    view: {},
  },
} as const

test('an attached file shows as a chip, and a press takes it off', async ($, on) => {
  mock.env(on, { HOME: '/home/me' })
  mock.clock(on)
  on('session.machine', () => ({
    value: {
      sysname: 'Linux',
      release: '6',
      machine: 'x64',
      packageManagers: [],
      runtimes: [],
    },
  }))
  on('fs.stat', () => ({
    value: { kind: 'file', size: 2048, mtimeMs: 0, isLink: false, version: 1 },
  }))

  const said = await $.command.run({
    command: 'attach',
    args: '/work/notes.md',
    origin: { kind: 'composer' },
    presentation: { isFullscreen: false, columns: 100 },
  })

  expect(said.text).toBe('Attached 1 file.')

  const ui = await $.ui.mount(BAND)
  const chip = await ui.find({ type: 'Text', text: /notes\.md/ })

  expect(chip?.text).toBe(' ▪ notes.md ')

  await ui.press({ key: 'remove:/work/notes.md' })

  expect(await ui.find({ type: 'Text', text: /notes\.md/ })).toBeUndefined()
  await ui.unmount()
})

test('a file over the size limit is left out', { options: { maxFileMb: 1 } }, async ($, on) => {
  mock.env(on, { HOME: '/home/me' })
  on('session.machine', () => ({
    value: {
      sysname: 'Linux',
      release: '6',
      machine: 'x64',
      packageManagers: [],
      runtimes: [],
    },
  }))
  on('fs.stat', () => ({
    value: {
      kind: 'file',
      size: 5 * 1_048_576,
      mtimeMs: 0,
      isLink: false,
      version: 1,
    },
  }))

  const said = await $.command.run({
    command: 'attach',
    args: '/work/big.bin',
    origin: { kind: 'composer' },
    presentation: { isFullscreen: false, columns: 100 },
  })

  expect(said.text).toBe('Left out: big.bin is over 1 MB.')
})

test('the controls are written into the line under the prompt', async ($, on) => {
  let tail: unknown

  mock.env(on, { HOME: '/home/me' })
  on('session.machine', () => ({
    value: {
      sysname: 'Linux',
      release: '6',
      machine: 'x64',
      packageManagers: [],
      runtimes: [],
    },
  }))
  on('fs.write', () => ({ value: undefined }))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)

    tail = 'tail' in e.props ? e.props.tail : undefined

    return <Text>line</Text>
  })

  const ui = await $.ui.mount({
    plugin: '1up',
    component: 'PromptHint',
    surface: 'terminal',
    props: { isDraft: false, isWorking: false, hint: '' },
  })

  expect(tail).toBe(' · + alt+a · ● alt+d')
  await ui.unmount()
})

test('the usage meter joins the labels at the right of that line', async $ => {
  const ui = await $.ui.mount({
    plugin: '1up',
    component: 'SessionMode',
    surface: 'terminal',
    props: { modes: ['focus'] },
  })

  expect(await ui.find({ key: 'meter' })).toBeDefined()
  // The card the pointer brings up over the meter.
  expect(await ui.find({ key: 'usage' })).toBeDefined()
  expect(
    await ui.find({ type: 'Text', text: /spent in this session/ }),
  ).toBeDefined()
  await ui.unmount()
})

test('the welcome is a row of its own, the thanks and the link apart', async $ => {
  const ui = await $.ui.mount({
    plugin: '1up',
    component: 'Placed',
    surface: 'terminal',
    props: { id: 'welcome', plugin: '1up' },
  })

  expect(
    await ui.find({ type: 'Text', text: /^Thanks for installing upgrade-cli by Jorg Cimperman$/ }),
  ).toBeDefined()
  expect(
    await ui.find({ type: 'Text', text: /^https:\/\/x\.com\/jorgcimperman$/ }),
  ).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^Quick start$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^everything else$/ })).toBeDefined()
  await ui.unmount()
})

test("the mascot stands beside Claude Code's own working line", async $ => {
  const ui = await $.ui.mount({
    plugin: '1up',
    component: 'Spinner',
    surface: 'terminal',
    props: { word: 'Combobulating', message: null, suffix: '…', mode: 'thinking' },
  })

  expect(await ui.find({ key: 'mascot' })).toBeDefined()
  await ui.unmount()
})

test('in the fullscreen layout the two controls are buttons above the input', async ($, on) => {
  let opened = 0

  mock.env(on, { HOME: '/home/me' })
  on('session.machine', () => ({
    value: {
      sysname: 'Linux',
      release: '6',
      machine: 'x64',
      packageManagers: [],
      runtimes: [],
    },
  }))
  on('process.run', () => {
    opened += 1

    return {
      value: {
        exitCode: 1,
        stdout: '',
        stderr: '',
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    }
  })

  const ui = await $.ui.mount({
    ...BAND,
    viewport: { columns: 120, rows: 40, isFullscreen: true },
  })

  expect(await ui.find({ key: 'mic' })).toBeDefined()
  await ui.press({ key: 'attach' })

  // The press went for the system's file picker.
  expect(opened).toBeGreaterThan(0)
  await ui.unmount()
})

test('while another window has the focus the buttons and the line are hidden', async ($, on) => {
  let hint: string | undefined

  on('state.get', { plugin: 'engine', key: 'focus' }, () => ({
    value: { value: 'blurred' as const, version: 1 },
  }))
  on('ui.render', { component: 'PromptHint' }, ($, e) => {
    hint = e.props.hint

    return { type: 'engine', ref: 0 }
  })

  const band = await $.ui.mount({
    ...BAND,
    viewport: { columns: 120, rows: 40, isFullscreen: true },
  })

  expect(await band.find({ key: 'attach' })).toBeUndefined()
  await band.unmount()

  const line = await $.ui.mount({
    plugin: '1up',
    component: 'PromptHint',
    surface: 'terminal',
    viewport: { columns: 120, rows: 40, isFullscreen: true },
    props: { isDraft: false, isWorking: false, hint: '(shift+tab to cycle)' },
  })

  expect(hint).toBe('')
  await line.unmount()

  const labels = await $.ui.mount({
    plugin: '1up',
    component: 'SessionMode',
    surface: 'terminal',
    props: { modes: ['focus'] },
  })

  // The labels go and the usage meter stays.
  expect(await labels.find({ key: 'meter' })).toBeDefined()
  // Hiding what is beneath is meant here.
  expect(await labels.keepsBeneath()).toBe(false)
  await labels.unmount()
})

test('a picture shows as a preview with a cross to take it off', async ($, on) => {
  // What attaching a picture leaves in the session, its preview with it.
  on('state.get', { plugin: '1up', key: 'attachments' }, () => ({
    value: {
      value: {
        shape: 'files-1',
        value: [
          {
            path: '/tmp/cat.png',
            name: 'cat.png',
            size: 2048,
            thumb: 'a1b2c3'.repeat(144),
          },
        ],
      },
      version: 1,
    },
  }))

  const ui = await $.ui.mount({
    ...BAND,
    viewport: { columns: 120, rows: 40, isFullscreen: true },
  })

  expect(await ui.find({ key: 'preview:/tmp/cat.png' })).toBeDefined()
  expect(await ui.find({ key: 'remove:/tmp/cat.png' })).toBeDefined()
  // The name and size chip gives way to the picture: the name is kept for
  // the pointer, and the size chip with its cross is gone.
  expect(await ui.find({ type: 'Text', text: /cat\.png/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /✕ $/ })).toBeUndefined()
  // Ctrl+v pastes a picture, so the row has no button for it.
  expect(await ui.find({ key: 'attach' })).toBeDefined()
  expect(await ui.find({ key: 'paste' })).toBeUndefined()
  await ui.unmount()
})

test('the mic button shows warming up, then ready with a pause mark', async ($, on) => {
  let mic = ''

  on('state.get', { plugin: '1up', key: 'listening' }, () => ({
    value: { value: { shape: 'listening-2', value: mic }, version: 1 },
  }))

  const idle = await $.ui.mount({
    ...BAND,
    viewport: { columns: 120, rows: 40, isFullscreen: true },
  })

  expect(await idle.find({ type: 'Text', text: /\u25cf/ })).toBeDefined()
  expect(await idle.find({ type: 'Text', text: /\u2590 \u258c/ })).toBeUndefined()
  await idle.unmount()

  // Warming up: a hollow mark, and no pause mark yet, since nothing that is
  // said now is heard.
  mic = 'starting'

  const warming = await $.ui.mount({
    ...BAND,
    viewport: { columns: 120, rows: 40, isFullscreen: true },
  })

  expect(await warming.find({ type: 'Text', text: /\u25cc/ })).toBeDefined()
  expect(await warming.find({ type: 'Text', text: /\u2590 \u258c/ })).toBeUndefined()
  await warming.unmount()

  mic = 'ready'

  const busy = await $.ui.mount({
    ...BAND,
    viewport: { columns: 120, rows: 40, isFullscreen: true },
  })

  expect(await busy.find({ key: 'mic' })).toBeDefined()
  expect(await busy.find({ type: 'Text', text: /\u2590 \u258c/ })).toBeDefined()
  expect(await busy.find({ type: 'Text', text: /\u25cf/ })).toBeUndefined()
  await busy.unmount()
})

const MENU = {
  plugin: '1up',
  component: 'Pane',
  requestId: '1up-menu',
  surface: 'terminal',
  props: {
    title: '1UP',
    isFocused: true,
    bodyColumns: 110,
    placement: 'full',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

test('the menu shows every choice as a button, and the guide on its tab', async ($, on) => {
  let tab = 'controls'

  on('state.get', { plugin: '1up', key: 'menu' }, () => ({
    value: {
      value: {
        shape: 'menu-1',
        value: {
          tab,
          services: [
            { id: 'wispr', label: 'Wispr Flow' },
            { id: 'system', label: 'System dictation' },
          ],
          service: 'wispr',
          note: '',
        },
      },
      version: 1,
    },
  }))

  const controls = await $.ui.mount(MENU)

  for (const key of [
    'tab:controls',
    'tab:guide',
    'mic:wispr',
    'mic:system',
    'links:figma',
    'links:all',
    'links:off',
    'chime:all',
    'chime:long',
    'chime:off',
    'mascot:on',
    'mascot:off',
    'open:look',
    'open:font',
    'open:skills',
    'open:setup',
    'chime',
  ]) {
    expect(await controls.find({ key })).toBeDefined()
  }

  expect(await controls.find({ type: 'Text', text: /USAGE/ })).toBeDefined()
  await controls.unmount()

  tab = 'guide'

  const guide = await $.ui.mount(MENU)

  expect(await guide.find({ type: 'Text', text: /^\/skill-manager$/ })).toBeDefined()
  expect(await guide.find({ type: 'Text', text: /ATTACH/ })).toBeDefined()
  expect(await guide.find({ key: 'mic:wispr' })).toBeUndefined()
  await guide.unmount()
})

test('the band carries a button for the menu', async $ => {
  const ui = await $.ui.mount({
    ...BAND,
    viewport: { columns: 120, rows: 40, isFullscreen: true },
  })

  expect(await ui.find({ key: 'menu' })).toBeDefined()
  await ui.unmount()
})

const SETUP = {
  plugin: '1up',
  component: 'Pane',
  requestId: '1up-setup',
  surface: 'terminal',
  props: {
    title: '1UP · Wispr Flow setup',
    isFocused: true,
    bodyColumns: 100,
    placement: 'full',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

test('the Wispr Flow guide draws each step with its button, per system', async ($, on) => {
  let system = 'mac'

  on('state.get', { plugin: '1up', key: 'setup' }, () => ({
    value: {
      value: { shape: 'setup-1', value: { system, note: '' } },
      version: 1,
    },
  }))

  const mac = await $.ui.mount(SETUP)

  for (const key of [
    'system:mac',
    'system:windows',
    'step:wispr',
    'step:microphone',
    'step:accessibility',
    'step:use',
  ]) {
    expect(await mac.find({ key })).toBeDefined()
  }

  expect(await mac.find({ type: 'Text', text: /Allow Accessibility/ })).toBeDefined()
  await mac.unmount()

  system = 'windows'

  const windows = await $.ui.mount(SETUP)

  expect(await windows.find({ key: 'step:microphone' })).toBeDefined()
  expect(await windows.find({ key: 'step:accessibility' })).toBeUndefined()
  await windows.unmount()
})

const AGENTS = {
  plugin: '1up',
  component: 'Pane',
  requestId: '1up-agents',
  surface: 'terminal',
  props: {
    title: '1UP · Agents',
    isFocused: true,
    bodyColumns: 120,
    placement: 'full',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

test('the agents pane starts an agent and gives it a tab to watch and tell', async ($, on) => {
  const started: { prompt: string; kind: string }[] = []
  const told: string[] = []
  let status: 'running' | 'completed' = 'running'

  const clock = mock.clock(on)
  // The session is in auto mode, as the next agent is to be: kinds as they are.
  on('state.get', { plugin: 'engine', key: 'mode' }, () => ({
    value: { value: 'auto', version: 1 },
  }))
  on('agent.spawn', (_$, e) => {
    // The kit hands the spawn over as the Agent tool's own call spells it.
    const sent = e as unknown as Record<string, unknown>

    started.push({
      prompt: String(sent['prompt']),
      kind: String(sent['subagentType'] ?? sent['subagent_type']),
    })

    return { model: 'sample-model', agentId: 'a1' }
  })
  on('agent.list', () => ({
    value:
      started.length === 0
        ? []
        : [
            {
              id: 'a1',
              description: 'Find the slow query',
              type: 'Explore',
              status,
              kind: 'local_agent' as const,
              taskStatus: status,
              label: 'Reading the query log',
              startTime: 0,
              cwd: '/work',
              model: 'sample-model',
              tokenCount: 12_000,
              tokenSamples: [],
              hasRow: true,
              contextWindowSize: 200_000,
            },
          ],
  }))
  on('session.messages', () => ({
    value: [
      {
        role: 'assistant' as const,
        text: 'Looking at the logs.',
        toolUses: [
          { tool_use_id: 't1', tool: 'Grep', input: { pattern: 'SELECT' } },
        ],
      },
    ],
  }))
  on('session.send', (_$, e) => {
    told.push(e.text)

    return { isDelivered: true as const }
  })

  const pane = await $.ui.mount(AGENTS)

  expect(await pane.find({ key: 'tab:new' })).toBeDefined()
  // The next agent's settings are one row; a press moves one on.
  expect(await pane.find({ key: 'set:kind' })).toBeDefined()
  expect(await pane.find({ key: 'set:model' })).toBeDefined()
  expect(await pane.find({ key: 'tab:a1' })).toBeUndefined()
  // Beside the task field: the mic, and the files a task can carry.
  expect(await pane.find({ key: 'task:mic' })).toBeDefined()
  expect(await pane.find({ key: 'task:attach' })).toBeDefined()

  // General to Explore; this session's effort to low, medium, high.
  await pane.press({ key: 'set:kind' })
  await pane.press({ key: 'set:effort' })
  await pane.press({ key: 'set:effort' })
  await pane.press({ key: 'set:effort' })
  await pane.input({ key: 'task', text: 'Find the slow query' })

  expect(started).toEqual([
    { prompt: 'Find the slow query', kind: 'Explore' },
  ])
  // Its tab is there and shown: what it is doing, and each tool it used.
  expect(await pane.find({ key: 'tab:a1' })).toBeDefined()
  // The line that moves while it works says what it is doing.
  expect((await pane.find({ key: 'working:a1' }))?.props['props']).toMatchObject({
    text: 'Reading the query log',
    detail: '12k tokens',
  })
  expect(await pane.find({ type: 'Text', text: /Grep SELECT/ })).toBeDefined()
  // Its steps fold: a press opens them, each on a row of its own.
  expect(await pane.find({ type: 'Text', text: /^1 step$/ })).toBeUndefined()
  await pane.press({ key: 'steps:1' })
  expect(await pane.find({ type: 'Text', text: /^1 step$/ })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: /^Grep SELECT$/ })).toBeDefined()
  await pane.press({ key: 'steps:1' })
  // The same fold from beside the other actions, outside what scrolls.
  expect(await pane.find({ type: 'Text', text: /^ Show steps $/ })).toBeDefined()
  await pane.press({ key: 'steps' })
  expect(await pane.find({ type: 'Text', text: /^1 step$/ })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: /^ Hide steps $/ })).toBeDefined()
  await pane.press({ key: 'steps' })
  expect(await pane.find({ type: 'Text', text: /^1 step$/ })).toBeUndefined()
  // What it was asked, and the effort chosen for it.
  expect(await pane.find({ type: 'Text', text: /^Find the slow query$/ })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: /high effort/ })).toBeDefined()
  expect(await pane.find({ key: 'stop' })).toBeDefined()
  // The "Tell it" field has the same + and mic as the task field.
  expect(await pane.find({ key: 'tell:attach' })).toBeDefined()
  expect(await pane.find({ key: 'tell:mic' })).toBeDefined()

  await pane.input({ key: 'tell', text: 'Only the orders table' })
  expect(told).toEqual(['Only the orders table'])

  // Back on the first tab it is one of the rows; ended, it can't be stopped.
  status = 'completed'
  await pane.press({ key: 'tab:new' })
  expect(await pane.find({ key: 'task' })).toBeDefined()
  // Its row on the first tab opens its tab.
  await pane.press({ key: 'row:a1' })
  expect(await pane.find({ key: 'tell' })).toBeDefined()
  // What it said is drawn as an answer is, not as plain rows.
  expect((await pane.find({ type: 'Markdown' }))?.props['text']).toBe(
    'Looking at the logs.',
  )
  expect(await pane.find({ key: 'stop' })).toBeUndefined()

  // The keys: n is the first tab, an arrow the tab beside it, a number its agent.
  await pane.key({ key: 'n' })
  expect(await pane.find({ key: 'task' })).toBeDefined()
  await pane.key({ key: 'right' })
  expect(await pane.find({ key: 'tell' })).toBeDefined()
  await pane.key({ key: 'right' })
  expect(await pane.find({ key: 'task' })).toBeDefined()
  await pane.key({ key: '1' })
  expect(await pane.find({ key: 'tell' })).toBeDefined()

  // The button by the prompt is there while there are tabs. All of it has
  // been looked at, so it carries no light.
  const band = await $.ui.mount({
    ...BAND,
    viewport: { columns: 120, rows: 40, isFullscreen: true },
  })

  expect(await band.find({ key: 'agents' })).toBeDefined()
  expect(await band.find({ type: 'Text', text: /^●$/ })).toBeUndefined()

  // Closed, its tab stays closed, though the engine goes on listing it.
  expect(await pane.find({ key: 'stop' })).toBeUndefined()
  await pane.press({ key: 'close' })
  expect(await pane.find({ key: 'tab:a1' })).toBeUndefined()
  await clock.advance(6000)
  expect(await pane.find({ key: 'tab:a1' })).toBeUndefined()
  expect(await pane.find({ key: 'task' })).toBeDefined()
  // No tabs: no button.
  expect(await band.find({ key: 'agents' })).toBeUndefined()
  await band.unmount()
  await pane.unmount()
})

test('a field of the agents pane runs a slash command and walks what was written', async ($, on) => {
  const asked: string[] = []

  on('agent.list', () => ({ value: [] }))
  on('command.run', { command: 'status' }, (_$, e) => {
    asked.push(`${e.command} ${e.args}`.trim())

    return { text: 'All **good**' }
  })

  const pane = await $.ui.mount(AGENTS)

  await pane.input({ key: 'task', text: '/status now' })
  expect(asked).toEqual(['status now'])
  // What it printed shows in the pane, drawn as an answer is.
  expect((await pane.find({ type: 'Markdown' }))?.props['text']).toBe(
    'All **good**',
  )

  // The stop before the field is Up: the line written before is back.
  await pane.press({ key: 'task:older' })
  expect((await pane.find({ key: 'task' }))?.props['value']).toBe('/status now')
  // The stop after it is Down: back to what was being typed, nothing.
  await pane.press({ key: 'task:newer' })
  expect((await pane.find({ key: 'task' }))?.props['value']).toBe('')

  await pane.press({ key: 'ran:close' })
  expect(await pane.find({ type: 'Markdown' })).toBeUndefined()
  await pane.unmount()
})

test('an agent in another mode than the session is started as a type of the pane', async ($, on) => {
  const kinds: string[] = []
  const specs: { name: string; mode: string }[] = []

  on('state.get', { plugin: 'engine', key: 'mode' }, () => ({
    value: { value: 'auto', version: 1 },
  }))
  on('agent.list', () => ({ value: [] }))
  on('agent.register', (_$, e) => {
    const spec = e as unknown as Record<string, unknown>

    specs.push({
      name: String(spec['name']),
      mode: String(spec['permissionMode']),
    })

    return { value: { agent: `1up:${String(spec['name'])}` } }
  })
  on('agent.spawn', (_$, e) => {
    const sent = e as unknown as Record<string, unknown>

    kinds.push(String(sent['subagentType'] ?? sent['subagent_type']))

    return { model: 'sample-model', agentId: 'b1' }
  })

  const pane = await $.ui.mount(AGENTS)

  // Auto, as the session: the kind as it is, nothing registered.
  expect(await pane.find({ key: 'set:mode' })).toBeDefined()
  await pane.input({ key: 'task', text: 'Count the tests' })
  expect(kinds).toEqual(['general-purpose'])
  expect(specs).toEqual([])

  // Auto to ask: the pane's own General, registered with that mode.
  await pane.press({ key: 'tab:new' })
  await pane.press({ key: 'set:mode' })
  await pane.input({ key: 'task', text: 'Count them again' })
  expect(specs).toEqual([{ name: 'pane-general-default', mode: 'default' }])
  expect(kinds).toEqual(['general-purpose', '1up:pane-general-default'])
  await pane.unmount()
})

test('a picture a task carries shows as a preview in the agents pane', async ($, on) => {
  on('agent.list', () => ({ value: [] }))
  on('state.get', { plugin: '1up', key: 'agents' }, () => ({
    value: {
      value: {
        shape: 'agents-5',
        value: {
          tab: 'new',
          list: [],
          feed: [],
          answer: '',
          kinds: ['general-purpose'],
          kind: 'general-purpose',
          model: '',
          effort: '',
          held: '',
          efforts: {},
          tasks: {},
          cleared: [],
          unread: [],
          draft: '',
          files: [
            {
              path: '/work/shot.png',
              name: 'shot.png',
              size: 2048,
              thumb: 'a0b0c0'.repeat(144),
            },
            { path: '/work/notes.txt', name: 'notes.txt', size: 120 },
          ],
          isActivityOpen: false,
          now: 0,
          note: '',
        },
      },
      version: 1,
    },
  }))

  const pane = await $.ui.mount(AGENTS)

  // The picture is drawn, with a cross to take it off; the text file is a chip.
  expect(await pane.find({ key: 'preview:file:/work/shot.png' })).toBeDefined()
  expect(await pane.find({ key: 'file:/work/shot.png' })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: /▪ shot\.png/ })).toBeUndefined()
  expect(await pane.find({ type: 'Text', text: /▪ notes\.txt/ })).toBeDefined()
  await pane.unmount()
})

test('an agent refused after a Stop is held, and started when that is over', async ($, on) => {
  let isStopped = true
  const efforts: unknown[] = []

  mock.clock(on)
  on('agent.spawn', (_$, e) => {
    efforts.push((e as unknown as Record<string, unknown>)['effort'])

    return isStopped
      ? { deny: 'the session was stopped and nobody has sent input since' }
      : { model: 'sample-model', agentId: 'a1' }
  })
  on('agent.list', () => ({
    value: isStopped
      ? []
      : [
          {
            id: 'a1',
            description: 'Tidy the notes',
            type: 'general-purpose',
            status: 'running' as const,
            kind: 'local_agent' as const,
            taskStatus: 'running' as const,
            label: 'Reading',
            startTime: 0,
            cwd: '/work',
            tokenCount: 0,
            tokenSamples: [],
            hasRow: true,
          },
        ],
  }))
  on('session.messages', () => ({ value: [] }))

  const pane = await $.ui.mount(AGENTS)

  expect(await pane.find({ key: 'set:effort' })).toBeDefined()

  await pane.input({ key: 'task', text: 'Tidy the notes' })
  expect(await pane.find({ key: 'held:start' })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: /Tidy the notes/ })).toBeDefined()
  expect(await pane.find({ key: 'tab:a1' })).toBeUndefined()

  // Still stopped: it stays held. Then the person's message lifts the Stop.
  await pane.press({ key: 'held:start' })
  expect(await pane.find({ key: 'held:start' })).toBeDefined()
  isStopped = false
  await pane.press({ key: 'held:start' })
  expect(await pane.find({ key: 'tab:a1' })).toBeDefined()
  expect(await pane.find({ key: 'held:start' })).toBeUndefined()
  // No effort was chosen, so none was sent.
  expect(efforts.every(effort => effort === undefined)).toBe(true)
  await pane.unmount()
})
