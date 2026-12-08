import { expect, mock, test } from 'claude-code/testing'

// In a file of its own: tabs are brought back once each time the mod loads.
const AGENTS = {
  plugin: '1up',
  component: 'Pane',
  requestId: '1up-agents',
  surface: 'terminal',
  props: {
    title: '1UP · Agents',
    isFocused: true,
    bodyColumns: 120,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

test('a tab kept from an earlier session is back with what was said, until it is closed', async ($, on) => {
  // Kept with no folder told, so it comes back wherever the test runs.
  const here = ''

  mock.clock(on)

  mock.store(on, {
    'agent-tab:z9': {
      row: {
        id: 'z9',
        name: 'Old agent',
        type: 'Explore',
        status: 'running',
        label: '',
        model: 'sample-model',
        effort: '',
        startTime: 5,
        tokens: 900,
        window: 200_000,
        cwd: here,
      },
      task: 'Find the slow query',
      effort: '',
      feed: ['uFind the slow query', 'aIt is the **orders** join.'],
      answer: 'It is the **orders** join.',
      cwd: here,
      savedAt: 7,
    },
    // Kept in another folder: not this session's to show.
    'agent-tab:y8': {
      row: { id: 'y8', name: 'Elsewhere', status: 'completed' },
      task: 'Other work',
      feed: [],
      answer: 'Done.',
      cwd: '/some/other/folder',
      savedAt: 8,
    },
  })
  // This session knows nothing of it: no agent listed, nothing to read.
  on('agent.list', () => ({ value: [] }))
  on('session.messages', () => ({ value: [] }))

  // The mod was loaded before this store was there; the tabs are read again
  // when the pane is opened, as they are when a session starts.
  await $.command.run({
    command: 'agent-tabs',
    args: '',
    origin: { kind: 'composer' },
    presentation: { isFullscreen: true, columns: 160 },
  })

  const pane = await $.ui.mount(AGENTS)

  expect(await pane.find({ key: 'tab:z9' })).toBeDefined()
  expect(await pane.find({ key: 'tab:y8' })).toBeUndefined()
  await pane.press({ key: 'tab:z9' })
  expect((await pane.find({ type: 'Markdown' }))?.props['text']).toBe(
    'It is the **orders** join.',
  )
  // It was at work when the session ended: it is not any more.
  expect(await pane.find({ key: 'stop' })).toBeUndefined()

  // Closed, it is kept no longer.
  await pane.press({ key: 'close' })
  expect(await pane.find({ key: 'tab:z9' })).toBeUndefined()
  await pane.unmount()
})
