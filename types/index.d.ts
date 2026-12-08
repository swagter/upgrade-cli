export type UpgradePackAttachment = {
  path: string
  name: string
  size: number
  // A picture's preview: a square grid of its pixels, six hex digits each.
  thumb?: string
}

export type UpgradePackWindow = { percent: number; resetsAt: string | null }

export type UpgradePackUsage = {
  context: number | null
  fiveHour: UpgradePackWindow | null
  week: UpgradePackWindow | null
  month: string
  monthTokens: number
  // Tokens spent in this session, counted from when the mod first saw it.
  sessionTokens: number
  // Tokens spent in every session since the mod began counting.
  totalTokens: number
}

export type UpgradePackQuestion = {
  question: string
  header: string
  multiSelect: boolean
  options: { label: string; description: string }[]
}

export type UpgradePackAsk = {
  id: string
  questions: UpgradePackQuestion[]
  index: number
  answers: Record<string, string>
  picked: number[]
  files: string[]
}

export type UpgradePackPlace = {
  dir: string
  label: string
  scope: 'user' | 'project'
}

export type UpgradePackSkillCopy = { dir: string; hash: string }

export type UpgradePackSkill = {
  name: string
  description: string
  copies: UpgradePackSkillCopy[]
}

export type UpgradePackSkillIndex = {
  scannedAt: number
  places: UpgradePackPlace[]
  skills: UpgradePackSkill[]
}

export type UpgradePackSkillsUi = {
  view: 'tree' | 'pick'
  filter: string
  source: string
  target: string
  picked: string[]
  page: number
  note: string
  isBusy: boolean
}

export type UpgradePackFontUi = {
  terminal: string
  current: string | null
  note: string
  isBusy: boolean
}

export type UpgradePackLook = {
  accent: 'orange' | 'blue' | 'purple'
  code: 'engine' | 'warm' | 'ocean' | 'violet'
  dimLines: boolean
  note: string
}

export type UpgradePackMenu = {
  tab: 'controls' | 'guide'
  // The dictation services this machine has, and the one in use.
  services: { id: string; label: string }[]
  service: string | null
  note: string
}

// The choices made in the menu, as the session holds them while it draws.
export type UpgradePackPrefs = {
  links: 'off' | 'figma' | 'all'
  chime: 'off' | 'all' | 'long'
  mascot: boolean
}

// One agent as the agents pane shows it.
export type UpgradePackAgent = {
  id: string
  name: string
  type: string
  status: string
  label: string
  model: string
  effort: string
  startTime: number
  tokens: number
  window: number
  cwd: string
}

// The agents pane: the tab shown, the agents, what the shown one did and
// answered, and the choices for the next one started.
export type UpgradePackAgents = {
  tab: string
  list: UpgradePackAgent[]
  feed: string[]
  answer: string
  kinds: string[]
  kind: string
  model: string
  effort: string
  // How the next agent's permission asks are decided: a permission mode.
  mode: string
  held: string
  // By agent: the effort chosen for it, and the task it was given.
  efforts: Record<string, string>
  tasks: Record<string, string>
  // Tabs the person closed, and tabs with news they have not looked at.
  cleared: string[]
  unread: string[]
  // The task field: what was spoken into it, and the files it carries.
  draft: string
  files: { path: string; name: string; size: number; thumb?: string }[]
  // Whether the steps an agent took are shown one by one, or folded.
  isActivityOpen: boolean
  now: number
  note: string
}

// The agents button by the prompt: how many tabs, and its light.
export type UpgradePackAgentsBadge = {
  tabs: number
  light: '' | 'working' | 'attention'
}

// The "Tell it" field of an agent's tab: the agent it is for, what was
// spoken into it and the files that go with the message.
export type UpgradePackAgentsTell = {
  to: string
  draft: string
  files: { path: string; name: string; size: number; thumb?: string }[]
}

// What was written in the agents pane's fields, the newest last, and the
// walk through it with Up and Down.
export type UpgradePackAgentsPast = {
  list: string[]
  at: number
  held: string
}

// The slash command last run from the agents pane and what it printed, and
// the commands that fit what is being typed.
export type UpgradePackAgentsRan = {
  command: string
  text: string
  isBusy: boolean
  hints: string[]
}

// The Wispr Flow setup guide: whose steps it shows, and its last word.
export type UpgradePackSetup = {
  system: 'mac' | 'windows'
  note: string
}

declare module 'claude-code' {
  interface PluginState {
    '1up': {
      attachments: Shaped<UpgradePackAttachment[]>
      // The Figma links pasted in this session; a link's place is its tag's number.
      links: Shaped<string[]>
      // True while the mod itself listens on the microphone.
      listening: Shaped<'' | 'starting' | 'ready'>
      menu: Shaped<UpgradePackMenu>
      setup: Shaped<UpgradePackSetup>
      agents: Shaped<UpgradePackAgents>
      agentsBadge: Shaped<UpgradePackAgentsBadge>
      agentsTell: Shaped<UpgradePackAgentsTell>
      agentsPast: Shaped<UpgradePackAgentsPast>
      agentsRan: Shaped<UpgradePackAgentsRan>
      prefs: Shaped<UpgradePackPrefs>
      usage: Shaped<UpgradePackUsage>
      ask: Shaped<UpgradePackAsk | null>
      skills: Shaped<UpgradePackSkillIndex | null>
      skillsUi: Shaped<UpgradePackSkillsUi>
      fontUi: Shaped<UpgradePackFontUi>
      look: Shaped<UpgradePackLook>
    }
  }
}
