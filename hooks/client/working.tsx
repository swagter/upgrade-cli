import type { ClientModule } from 'claude-code'

// The line that moves while an agent works, the way Claude Code's own does
// while a turn runs: a mark that turns, what is being done, and for how long.
export type WorkingProps = {
  // Which strip this is: another agent's starts its count again.
  id: string
  color: string
  // What is being done, without the ellipsis.
  text: string
  // Seconds at work when the pane last looked: the strip counts on from it.
  seconds: number
  // What follows the time inside the brackets; '' for nothing.
  detail: string
}

const STEP_MS = 120

// The marks Claude Code's own line turns through, every one a single cell.
export const FRAMES = ['·', '✢', '*', '✶', '✻', '✽'] as const

// The mark at a tick: up the frames and back down, so it never jumps from
// the last one to the first.
export const frameAt = (tick: number): string => {
  const span = FRAMES.length * 2 - 2
  const at = ((tick % span) + span) % span

  return FRAMES[at < FRAMES.length ? at : span - at] ?? '*'
}

// The seconds to show: what the strip was told, and the ticks since.
export const secondsAt = (told: number, toldAt: number, tick: number): number =>
  told + Math.floor(((tick - toldAt) * STEP_MS) / 1000)

export const clockText = (seconds: number): string => {
  const whole = Math.max(0, Math.floor(seconds))
  const minutes = Math.floor(whole / 60)

  return minutes === 0
    ? `${whole}s`
    : minutes < 60
      ? `${minutes}m ${whole % 60}s`
      : `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

// What each strip was last told and the tick it was told at, and the
// seconds it last showed: the pane looks every few seconds, and the count
// between two looks is the strip's own.
const told = new Map<string, { seconds: number; at: number; shown: number }>()

const Working: ClientModule<WorkingProps, { tick: number }> = (
  props,
  surface,
) => {
  const { Box, Text } = surface.elements
  const tick = surface.state?.tick ?? 0

  // Once an instance: the clock that moves the mark and the seconds.
  if (surface.state === undefined) {
    let count = 0

    surface.setState({ tick: 0 })
    surface.every(STEP_MS, () => {
      count += 1
      surface.setState({ tick: count })
    })
  }

  const last = told.get(props.id)
  const base =
    last === undefined || last.seconds !== props.seconds || tick < last.at
      ? {
          seconds: props.seconds,
          at: tick,
          // A count that starts over (the agent was woken) starts low again.
          shown:
            last !== undefined && props.seconds >= last.shown - 5
              ? last.shown
              : 0,
        }
      : last
  // Never backwards: a late look takes no second back.
  const shown = Math.max(base.shown, secondsAt(base.seconds, base.at, tick))

  told.set(props.id, { ...base, shown })

  const text = props.text.trim() === '' ? 'Working' : props.text.trim()
  const inside = [clockText(shown), props.detail].filter(part => part !== '')

  return (
    <Box flexDirection="row" columnGap={1}>
      <Text color={props.color}>
        {surface.isMotionReduced ? '✻' : frameAt(tick)}
      </Text>
      <Text color={props.color}>{/…$/.test(text) ? text : `${text}…`}</Text>
      <Text dimColor>{`(${inside.join(' · ')})`}</Text>
    </Box>
  )
}

export default Working
