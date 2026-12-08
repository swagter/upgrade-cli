import type { ClientModule } from 'claude-code'

// The agents pane's keys. A pane seated over the whole window raises no key
// hooks, so this strip listens instead: it holds the keys when the pane
// opens, tells the hooks module which tab is wanted, and draws the hint.
export type TabKeysProps = {
  color: string
  // Whether the tab shown is the one that starts an agent.
  isNew: boolean
}

export type TabAction =
  | { step: number }
  | { jump: number }
  | { act: 'new' | 'type' }

// What a key asks for: the tab beside the one shown, a tab by its number,
// the first tab, or the field to type in. Plain keys only, the same on every
// keyboard: nothing here needs Alt, Option or a function key.
export const tabAction = (key: string): TabAction | undefined =>
  key === 'left' || key === 'h' || key === '['
    ? { step: -1 }
    : key === 'right' || key === 'l' || key === ']'
      ? { step: 1 }
      : /^[1-9]$/.test(key)
        ? { jump: Number(key) }
        : key === 'n' || key === 'N'
          ? { act: 'new' }
          : key === 'return'
            ? { act: 'type' }
            : undefined

const TabKeys: ClientModule<TabKeysProps> = (props, surface) => {
  const { Box, Text } = surface.elements

  // One listener an instance: a later call replaces the one before.
  surface.onKey(event => {
    const action = tabAction(event.key)

    if (action !== undefined) {
      surface.post({ action: 'agents', ...action })
    }
  })

  const hint = (key: string, does: string) => (
    <Box flexDirection="row">
      <Text color={props.color}>{key}</Text>
      <Text dimColor>{` ${does}`}</Text>
    </Box>
  )

  // On the first tab the task field has the keys, so its keys are named.
  if (props.isNew) {
    return (
      <Box flexDirection="row" columnGap={2}>
        {hint('type', 'the task')}
        {hint('Enter', 'start the agent')}
        {hint('Tab', 'options and tabs')}
        {hint('Esc', 'close')}
      </Box>
    )
  }

  return (
    <Box flexDirection="row" columnGap={2}>
      {hint('← →', 'switch tabs')}
      {hint('1-9', 'jump to an agent')}
      {hint('n', 'new agent')}
      {hint('Enter', 'write to it')}
      {hint('Tab', 'buttons')}
      {hint('Esc', 'close')}
    </Box>
  )
}

export default TabKeys
