import { expect, test } from 'claude-code/testing'

const QUESTIONS = [
  {
    question: 'Which color?',
    header: 'Color',
    multiSelect: false,
    options: [
      { label: 'Blue', description: 'calm' },
      { label: 'Purple', description: 'bold' },
    ],
  },
]

const PANE = {
  plugin: '1up',
  component: 'Pane',
  requestId: '1up-ask',
  surface: 'terminal',
  props: {
    title: 'Question',
    isFocused: true,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

test("with no room for the pane, Claude Code's own dialog asks", async ($, on) => {
  let engineAsked = 0

  on('ui.open', () => ({ value: { isPlaced: false, reason: 'narrow' } }))
  on('tool.call', () => {
    engineAsked += 1

    return { result: { questions: QUESTIONS, answers: { 'Which color?': 'Blue' } } }
  })

  await $.tool.call({ tool: 'AskUserQuestion', questions: QUESTIONS })

  expect(engineAsked).toBe(1)
})

test('a question with previews keeps the dialog that draws them', async ($, on) => {
  let opened = 0
  let engineAsked = 0

  on('ui.open', () => {
    opened += 1

    return { value: { isPlaced: true } }
  })
  on('tool.call', () => {
    engineAsked += 1

    return { result: { questions: [], answers: {} } }
  })

  await $.tool.call({
    tool: 'AskUserQuestion',
    questions: [
      {
        question: 'Which layout?',
        header: 'Layout',
        multiSelect: false,
        options: [
          { label: 'A', description: '', preview: 'one' },
          { label: 'B', description: '', preview: 'two' },
        ],
      },
    ],
  })

  expect([opened, engineAsked]).toEqual([0, 1])
})

test('the pane says so when no question is open', async $ => {
  const ui = await $.ui.mount(PANE)

  expect((await ui.find({ type: 'Text' }))?.text).toBe('No question is open.')
  await ui.unmount()
})
