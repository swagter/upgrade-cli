import { atom, read, update } from 'claude-code'
import type { EngineInterface, On, PluginOptions } from 'claude-code'

import type { UpgradePackAsk, UpgradePackQuestion } from '../../types'
import { C, flagOption } from '../lib/format'
import { getAccent, getTint } from '../lib/look'
import { baseName, pickFiles } from '../lib/os'

// The scan follows a state value only from the file that declares it, so
// each file that reads one declares it, the same way everywhere.
const ask = atom({ plugin: '1up', key: 'ask' } as const, null, {
  shape: 'ask-2',
})

const PANE = '1up-ask'

const isAnswers = (value: unknown): value is Record<string, string> =>
  typeof value === 'object' &&
  value !== null &&
  Object.values(value).every(one => typeof one === 'string')

// An answer with the files the person attached to it, named so Claude reads
// them.
const withFiles = (answer: string, files: readonly string[]): string =>
  files.length === 0
    ? answer
    : `${answer}\n[attached files, read each before going on: ${files.join(', ')}]`

// Records the answer to the question on screen, then moves to the next one,
// or closes the pane with every answer once the last is in.
async function answer($: EngineInterface, text: string): Promise<void> {
  const state = await read($, ask)
  const question = state?.questions[state.index]

  if (state === null || question === undefined || text.trim() === '') {
    return
  }

  const answers = {
    ...state.answers,
    [question.question]: withFiles(text.trim(), state.files),
  }

  if (state.index + 1 < state.questions.length) {
    await update($, ask, () => ({
      ...state,
      answers,
      index: state.index + 1,
      picked: [],
      files: [],
    }))

    return
  }

  await update($, ask, () => null)
  await $.ui.close({ id: PANE, value: answers })
}

const rowsFor = (questions: readonly UpgradePackQuestion[]): number =>
  Math.min(
    26,
    9 + Math.max(...questions.map(question => question.options.length * 2)),
  )

export const registerAsk = (on: On, options: PluginOptions): void => {
  if (!flagOption(options, 'questionDialog', true)) {
    return
  }

  on('tool.call', { tool: 'AskUserQuestion' }, async ($, e, next) => {
    // A question that shows previews keeps Claude Code's own dialog, which
    // draws them side by side.
    const hasPreview = e.questions.some(question =>
      question.options.some(option => option.preview !== undefined),
    )

    if (hasPreview || e.questions.length === 0) {
      return next(e)
    }

    const questions: UpgradePackQuestion[] = e.questions.map(question => ({
      question: question.question,
      header: question.header,
      multiSelect: question.multiSelect,
      options: question.options.map(option => ({
        label: option.label,
        description: option.description,
      })),
    }))

    const isReady = await update($, ask, () => ({
      id: e.tool_use_id,
      questions,
      index: 0,
      answers: {},
      picked: [],
      files: [],
    })).then(
      () => true,
      () => false,
    )

    if (!isReady) {
      return next(e)
    }

    const closed = await $.ui
      .open({
        id: PANE,
        title: 'Question',
        focus: true,
        closeOnEscape: true,
        rows: rowsFor(questions),
        wait: true,
      })
      .catch(() => undefined)

    await update($, ask, () => null).catch(() => undefined)

    // No room for the pane here: Claude Code's own dialog asks instead.
    if (closed === undefined || !closed.isPlaced) {
      return next(e)
    }

    if (isAnswers(closed.value) && Object.keys(closed.value).length > 0) {
      return { result: { questions: e.questions, answers: closed.value } }
    }

    return {
      deny: 'The user closed the question without answering. Stop here and wait for what they say next.',
    }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Input, Text } = $.ui.resolve(e)
    const state: UpgradePackAsk | null = await read($, ask)
    const question = state?.questions[state.index]
    const accent = getAccent()
    const tint = getTint()

    if (state === null || question === undefined) {
      return <Text dimColor>No question is open.</Text>
    }

    const total = state.questions.length
    const toggle = (index: number) =>
      update($, ask, last =>
        last === null
          ? last
          : {
              ...last,
              picked: last.picked.includes(index)
                ? last.picked.filter(one => one !== index)
                : [...last.picked, index],
            },
      )
    const pickedLabels = state.picked
      .toSorted((a, b) => a - b)
      .flatMap(index => question.options[index]?.label ?? [])

    return (
      <Box flexDirection="column">
        <Box flexDirection="row" columnGap={1}>
          <Text color={C.ink} backgroundColor={accent}>
            {` ▚ ${question.header.toUpperCase()} `}
          </Text>
          {total > 1 && <Text dimColor>{`${state.index + 1} of ${total}`}</Text>}
        </Box>
        <Box marginY={1}>
          <Text bold>{question.question}</Text>
        </Box>
        <Box flexDirection="column" rowGap={1}>
          {question.options.map((option, index) => (
            <Box backgroundColor={tint} paddingX={1} flexDirection="column">
              <Button
                key={`option:${state.index}:${index}`}
                plain
                hotkey={String(index + 1)}
                onPress={() =>
                  question.multiSelect ? toggle(index) : answer($, option.label)
                }
              >
                {question.multiSelect && (
                  <Text color={accent}>
                    {state.picked.includes(index) ? '■ ' : '□ '}
                  </Text>
                )}
                {option.label}
              </Button>
              {option.description !== '' && (
                <Text dimColor>{`   ${option.description}`}</Text>
              )}
            </Box>
          ))}
        </Box>
        {question.multiSelect && (
          <Box marginTop={1}>
            <Button
              key={`done:${state.index}`}
              hotkey="d"
              onPress={() => answer($, pickedLabels.join(', '))}
            >
              {`Done with ${pickedLabels.length} picked`}
            </Button>
          </Box>
        )}
        <Box backgroundColor={tint} paddingX={1} marginTop={1} flexDirection="column">
          <Input
            key={`own:${state.index}`}
            label="✎"
            placeholder="write your own answer, Enter to send"
            submitLabel="send"
            onSubmit={typed => {
              void answer(
                $,
                [...pickedLabels, typed.trim()]
                  .filter(part => part !== '')
                  .join(', '),
              )
            }}
          />
          <Box flexDirection="row" columnGap={1} flexWrap="wrap">
            <Button
              key={`files:${state.index}`}
              plain
              hotkey="+"
              onPress={async () => {
                const picked = await pickFiles($, 'Attach to your answer')

                await update($, ask, last =>
                  last === null
                    ? last
                    : {
                        ...last,
                        files: [...new Set([...last.files, ...picked])],
                      },
                )
              }}
            >
              <Text color={C.blue}>attach files</Text>
            </Button>
            {state.files.map(file => (
              <Button
                key={`file:${file}`}
                plain
                onPress={() =>
                  update($, ask, last =>
                    last === null
                      ? last
                      : {
                          ...last,
                          files: last.files.filter(one => one !== file),
                        },
                  )
                }
              >
                <Text color={C.blue}>{`▪ ${baseName(file)} ✕`}</Text>
              </Button>
            ))}
          </Box>
        </Box>
      </Box>
    )
  })
}
