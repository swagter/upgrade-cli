import type { CommandRunResult } from 'claude-code'
import { atom, read, update } from 'claude-code'
import type { EngineInterface, On, PluginOptions } from 'claude-code'

import type {
  UpgradePackPlace,
  UpgradePackSkill,
  UpgradePackSkillIndex,
  UpgradePackSkillsUi,
} from '../../types'
import { C, textOption } from '../lib/format'
import { getAccent, getTint } from '../lib/look'
import {
  baseName,
  dirName,
  friendly,
  getMachine,
  getPlaces,
} from '../lib/os'

// The scan follows a state value only from the file that declares it, so
// each file that reads one declares it, the same way everywhere.
const skills = atom(
  { plugin: '1up', key: 'skills' } as const,
  null,
  { shape: 'skills-1' },
)

const skillsUi = atom(
  { plugin: '1up', key: 'skillsUi' } as const,
  {
    view: 'tree',
    filter: '',
    source: '',
    target: '',
    picked: [],
    page: 0,
    note: '',
    isBusy: false,
  },
  { shape: 'skills-ui-2' },
)

const PANE = '1up-skills'
const PAGE = 8
const MAX_FOLDERS = 120

// A short fingerprint of a text (FNV-1a), to tell two copies apart.
const hashOf = (text: string): string => {
  let hash = 0x811c9dc5

  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }

  return (hash >>> 0).toString(16).padStart(8, '0')
}

// Reads `name` and `description` from a skill file's front matter.
export const frontMatter = (
  text: string,
): { name: string | null; description: string } => {
  const block = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? ''
  const field = (key: string): string | null => {
    const found = new RegExp(`^${key}:[ \\t]*(.*)$`, 'm').exec(block)?.[1]

    return found === undefined
      ? null
      : found.trim().replace(/^(["'])(.*)\1$/, '$2')
  }

  return { name: field('name'), description: field('description') ?? '' }
}

async function listDirs($: EngineInterface, path: string): Promise<string[]> {
  return (await $.fs.list(path).catch(() => []))
    .filter(entry => entry.kind === 'dir')
    .map(entry => entry.name)
}

// The folder a transcript folder's sessions ran in, from the first lines of
// one of its transcripts.
async function projectOf(
  $: EngineInterface,
  folder: string,
  sep: string,
): Promise<string | null> {
  const entries = await $.fs.list(folder).catch(() => [])
  const transcript = entries
    .filter(entry => entry.kind === 'file' && entry.name.endsWith('.jsonl'))
    .sort((a, b) => b.mtimeMs - a.mtimeMs)[0]

  if (transcript === undefined) {
    return null
  }

  const head = await $.fs
    .read(`${folder}${sep}${transcript.name}`, {
      as: 'bytes',
      offset: 0,
      length: Math.min(transcript.size, 16_384),
    })
    .catch(() => undefined)

  if (head === undefined) {
    return null
  }

  // The path is plain ASCII in nearly every case; one that is not is skipped.
  const text = [...atobText(head.base64)].join('')
  const found = /"cwd":"((?:[^"\\]|\\.)*)"/.exec(text)?.[1]

  if (found === undefined) {
    return null
  }

  return Promise.resolve()
    .then(() => JSON.parse(`"${found}"`) as string)
    .catch(() => null)
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

function* atobText(base64: string): Generator<string> {
  const clean = base64.replace(/[^A-Za-z0-9+/]/g, '')

  for (let i = 0; i + 1 < clean.length; i += 4) {
    const chunk =
      (B64.indexOf(clean[i] ?? 'A') << 18) |
      (B64.indexOf(clean[i + 1] ?? 'A') << 12) |
      (B64.indexOf(clean[i + 2] ?? 'A') << 6) |
      B64.indexOf(clean[i + 3] ?? 'A')

    yield String.fromCharCode((chunk >> 16) & 255)
    if (i + 2 < clean.length) yield String.fromCharCode((chunk >> 8) & 255)
    if (i + 3 < clean.length) yield String.fromCharCode(chunk & 255)
  }
}

// Every folder that may hold skills: the person's own, this project, the
// projects beside and under it, every project Claude Code has a transcript
// for, and the folders named in the options.
async function findPlaces(
  $: EngineInterface,
  options: PluginOptions,
): Promise<UpgradePackPlace[]> {
  const { home, claude, sep } = await getPlaces($)
  const cwd = await $.session.cwd()
  const skillsIn = (project: string) =>
    [project, '.claude', 'skills'].join(sep)
  const projects = new Set<string>([cwd])
  const parent = dirName(cwd)

  for (const folder of [cwd, parent]) {
    for (const name of (await listDirs($, folder)).slice(0, MAX_FOLDERS)) {
      if (!name.startsWith('.')) {
        projects.add(`${folder}${sep}${name}`)
      }
    }
  }

  const transcripts = [claude, 'projects'].join(sep)

  for (const name of (await listDirs($, transcripts)).slice(0, MAX_FOLDERS)) {
    const project = await projectOf($, `${transcripts}${sep}${name}`, sep)

    if (project !== null) {
      projects.add(project)
    }
  }

  for (const root of textOption(options, 'skillRoots', '').split(/[;\n]/)) {
    if (root.trim() !== '') {
      projects.add(root.trim().replace(/[\\/]+$/, ''))
    }
  }

  const places: UpgradePackPlace[] = [
    { dir: [claude, 'skills'].join(sep), label: '~ (all projects)', scope: 'user' },
  ]
  const seen = new Set<string>([home.toLowerCase()])

  for (const project of projects) {
    const key = project.toLowerCase()
    const isHere = project === cwd

    if (seen.has(key)) {
      continue
    }

    seen.add(key)

    // This project is listed even with no skills yet: it is where a new
    // project takes its imports.
    if (isHere || (await $.fs.exists(skillsIn(project)).catch(() => false))) {
      places.push({
        dir: skillsIn(project),
        label: isHere
          ? `${friendly(project, home)} (here)`
          : friendly(project, home),
        scope: 'project',
      })
    }
  }

  return places
}

// Reads every skill in every place, grouped by name.
export async function scan(
  $: EngineInterface,
  options: PluginOptions,
): Promise<UpgradePackSkillIndex> {
  const { sep } = await getMachine($)
  const places = await findPlaces($, options)
  const byName = new Map<string, UpgradePackSkill>()

  for (const place of places) {
    for (const folder of await listDirs($, place.dir)) {
      const text = await $.fs
        .read(`${place.dir}${sep}${folder}${sep}SKILL.md`)
        .catch(() => undefined)

      if (text === undefined) {
        continue
      }

      const front = frontMatter(text)
      const name = front.name ?? folder
      const skill = byName.get(name) ?? {
        name,
        description: front.description,
        copies: [],
      }

      skill.copies.push({
        dir: `${place.dir}${sep}${folder}`,
        hash: hashOf(text),
      })
      byName.set(name, skill)
    }
  }

  return {
    scannedAt: await $.clock.now(),
    places,
    skills: [...byName.values()].sort((a, b) => a.name.localeCompare(b.name)),
  }
}

const placeOf = (
  index: UpgradePackSkillIndex,
  copyDir: string,
): UpgradePackPlace | undefined =>
  index.places.find(place => dirName(copyDir) === place.dir)

const isSplit = (skill: UpgradePackSkill): boolean =>
  new Set(skill.copies.map(copy => copy.hash)).size > 1

// A skill's tree: the skill, then a stem to each place that holds it, with
// `≠` on a copy whose text differs from the first.
export const treeLines = (
  index: UpgradePackSkillIndex,
  skill: UpgradePackSkill,
): string[] =>
  skill.copies.map((copy, at) => {
    const stem = at === skill.copies.length - 1 ? '└─' : '├─'
    const label = placeOf(index, copy.dir)?.label ?? copy.dir
    const differs = copy.hash !== skill.copies[0]?.hash

    return `${stem} ${label}${differs ? '  ≠' : ''}`
  })

async function copyFolder(
  $: EngineInterface,
  from: string,
  to: string,
  sep: string,
): Promise<void> {
  for (const entry of await $.fs.list(from)) {
    if (entry.kind === 'dir') {
      await copyFolder($, `${from}${sep}${entry.name}`, `${to}${sep}${entry.name}`, sep)
    } else if (entry.kind === 'file') {
      await $.fs.copy(`${from}${sep}${entry.name}`, `${to}${sep}${entry.name}`)
    }
  }
}

// Copies the named skills into a place. A skill already there is left as it
// is: the same text is counted as present, another text as one to merge.
async function importSkills(
  $: EngineInterface,
  index: UpgradePackSkillIndex,
  names: readonly string[],
  target: string,
  source: string,
): Promise<string> {
  const { sep } = await getMachine($)
  let added = 0
  let present = 0
  const differing: string[] = []

  for (const name of names) {
    const skill = index.skills.find(one => one.name === name)
    const from =
      skill?.copies.find(copy => dirName(copy.dir) === source) ??
      skill?.copies.find(copy => dirName(copy.dir) !== target)
    const there = skill?.copies.find(copy => dirName(copy.dir) === target)

    if (skill === undefined || from === undefined) {
      continue
    }

    if (there !== undefined) {
      if (there.hash === from.hash) {
        present += 1
      } else {
        differing.push(name)
      }

      continue
    }

    await copyFolder($, from.dir, `${target}${sep}${baseName(from.dir)}`, sep)
    added += 1
  }

  return [
    `Imported ${added} skill${added === 1 ? '' : 's'}`,
    present > 0 ? `${present} already there` : '',
    differing.length > 0
      ? `${differing.join(', ')} differ${differing.length === 1 ? 's' : ''} there: use Merge`
      : '',
  ]
    .filter(part => part !== '')
    .join('; ')
    .concat('.')
}

// What Claude is asked when the person merges skills that differ.
const mergePrompt = (
  index: UpgradePackSkillIndex,
  names: readonly string[],
  target: string,
): string => {
  const blocks = names.flatMap(name => {
    const skill = index.skills.find(one => one.name === name)

    return skill === undefined
      ? []
      : [`- ${name}\n${skill.copies.map(copy => `  - ${copy.dir}`).join('\n')}`]
  })

  return [
    'Merge these skills. Each is listed with the folders that hold a copy of it.',
    'For each skill, read every copy, combine them into one version that keeps what each copy adds and drops nothing either relies on, and tell me what differed.',
    `Write each merged skill to ${target} under its own folder name, with its supporting files. Do not change or delete the other copies.`,
    '',
    ...blocks,
  ].join('\n')
}

function say($: EngineInterface, note: string, isBusy = false) {
  return update($, skillsUi, state => ({ ...state, note, isBusy }))
}

async function rescan($: EngineInterface, options: PluginOptions) {
  await say($, 'Scanning...', true)

  const index = await scan($, options)
  const here = index.places.find(place => place.label.endsWith('(here)'))

  await update($, skills, () => index)
  await update($, skillsUi, state => ({
    ...state,
    target:
      index.places.some(place => place.dir === state.target) || here === undefined
        ? state.target
        : here.dir,
    note: `${index.skills.length} skills in ${index.places.length} places.`,
    isBusy: false,
  }))

  return index
}

const shown = (
  index: UpgradePackSkillIndex,
  ui: UpgradePackSkillsUi,
): UpgradePackSkill[] => {
  const filter = ui.filter.trim().toLowerCase()

  return index.skills.filter(
    skill =>
      (filter === '' ||
        skill.name.toLowerCase().includes(filter) ||
        skill.description.toLowerCase().includes(filter)) &&
      (ui.source === '' ||
        skill.copies.some(copy => dirName(copy.dir) === ui.source)),
  )
}

export async function startSkills($: EngineInterface): Promise<void> {
  await $.command.register({
    name: 'skill-manager',
    description: 'See every skill and where it lives; import or merge skills',
    argumentHint: '[tree | rescan]',
    immediate: true,
  })
}

// Opens the skill manager on a fresh scan.
export async function openSkills(
  $: EngineInterface,
  options: PluginOptions,
): Promise<void> {
  await rescan($, options)
  await $.ui.open({
    id: PANE,
    title: 'Skills',
    focus: true,
    closeOnEscape: true,
    placement: 'full',
  })
}

// /skill-manager, run by the command or by Enter on it while a turn is under way.
export async function runSkills(
  $: EngineInterface,
  args: string,
  options: PluginOptions,
): Promise<CommandRunResult> {
  const index = await rescan($, options)
  const asText = () =>
    index.skills
      .flatMap(skill => [
        `■ ${skill.name}`,
        ...treeLines(index, skill).map(line => `  ${line}`),
      ])
      .join('\n')

  if (args.trim() === 'tree') {
    return { text: asText(), isTextDisplayOnly: true }
  }

  const opened = await $.ui.open({
    id: PANE,
    title: 'Skills',
    focus: true,
    closeOnEscape: true,
    placement: 'full',
  })

  return opened.isPlaced ? {} : { text: asText(), isTextDisplayOnly: true }
}

export const registerSkills = (on: On, options: PluginOptions): void => {
  on('command.run', { command: 'skill-manager' }, ($, e) => runSkills($, e.args, options))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Input, Select, Text } = $.ui.resolve(e)
    const index = await read($, skills)
    const ui = await read($, skillsUi)
    const tint = getTint()
    const accent = getAccent()
    const set = (change: Partial<UpgradePackSkillsUi>) =>
      update($, skillsUi, state => ({ ...state, ...change }))

    if (index === null) {
      return <Text dimColor>Scanning for skills...</Text>
    }

    const list = shown(index, ui)
    const pages = Math.max(1, Math.ceil(list.length / PAGE))
    const page = Math.min(ui.page, pages - 1)
    const rows = list.slice(page * PAGE, page * PAGE + PAGE)
    const placeOptions = index.places.map(place => ({
      value: place.dir,
      label: place.label,
    }))
    const target = index.places.find(place => place.dir === ui.target)
    const toggle = (name: string) =>
      set({
        picked: ui.picked.includes(name)
          ? ui.picked.filter(one => one !== name)
          : [...ui.picked, name],
      })

    return (
      <Box flexDirection="column">
        <Box flexDirection="row" columnGap={2}>
          <Text color={C.ink} backgroundColor={accent}>
            {' ▚ SKILLS '}
          </Text>
          <Button
            key="view:tree"
            plain
            onPress={() => set({ view: 'tree', page: 0 })}
          >
            <Text color={ui.view === 'tree' ? accent : C.blue}>
              {ui.view === 'tree' ? '■ tree' : '□ tree'}
            </Text>
          </Button>
          <Button
            key="view:pick"
            plain
            onPress={() => set({ view: 'pick', page: 0 })}
          >
            <Text color={ui.view === 'pick' ? accent : C.blue}>
              {ui.view === 'pick' ? '■ import / merge' : '□ import / merge'}
            </Text>
          </Button>
          <Button key="rescan" plain onPress={() => rescan($, options)}>
            <Text color={C.blue}>↻ rescan</Text>
          </Button>
        </Box>
        <Input
          key="filter"
          label="Find:"
          placeholder="part of a name, Enter to filter"
          value={ui.filter}
          submitLabel="filter"
          onSubmit={typed => {
            void set({ filter: typed, page: 0 })
          }}
        />
        {ui.view === 'pick' && (
          <Select
            key="source"
            label="From:"
            options={[{ value: '', label: 'every place' }, ...placeOptions]}
            value={ui.source}
            onSelect={value => {
              void set({ source: value, page: 0 })
            }}
          />
        )}
        <Box flexDirection="column" marginY={1}>
          {rows.length === 0 && <Text dimColor>No skills match.</Text>}
          {rows.map(skill =>
            ui.view === 'tree' ? (
              <Box flexDirection="column">
                <Box backgroundColor={tint} paddingX={1} flexDirection="row">
                  <Text color={isSplit(skill) ? accent : C.blue}>■ </Text>
                  <Text bold>{skill.name}</Text>
                  <Text dimColor>
                    {`  ${skill.copies.length} place${skill.copies.length === 1 ? '' : 's'}${isSplit(skill) ? ', copies differ' : ''}`}
                  </Text>
                </Box>
                {treeLines(index, skill).map(line => (
                  <Text color={line.endsWith('≠') ? accent : C.blue}>
                    {`  ${line}`}
                  </Text>
                ))}
              </Box>
            ) : (
              <Box backgroundColor={tint} paddingX={1}>
                <Button
                  key={`pick:${skill.name}`}
                  plain
                  onPress={() => toggle(skill.name)}
                >
                  <Text
                    color={ui.picked.includes(skill.name) ? accent : C.blue}
                  >
                    {ui.picked.includes(skill.name) ? '■ ' : '□ '}
                  </Text>
                  {skill.name}
                  <Text dimColor>
                    {`  ${skill.copies.length}×${isSplit(skill) ? ' ≠' : ''}  ${skill.description.slice(0, 48)}`}
                  </Text>
                </Button>
              </Box>
            ),
          )}
        </Box>
        <Box flexDirection="row" columnGap={2}>
          <Button
            key="prev"
            plain
            onPress={() => set({ page: Math.max(0, page - 1) })}
          >
            <Text color={C.blue}>◀</Text>
          </Button>
          <Text dimColor>{`${page + 1} / ${pages}  ·  ${list.length} skills`}</Text>
          <Button
            key="next"
            plain
            onPress={() => set({ page: Math.min(pages - 1, page + 1) })}
          >
            <Text color={C.blue}>▶</Text>
          </Button>
        </Box>
        {ui.view === 'pick' && (
          <Box flexDirection="column" marginTop={1}>
            <Select
              key="target"
              label="Into:"
              options={placeOptions}
              value={ui.target}
              onSelect={value => {
                void set({ target: value })
              }}
            />
            <Box flexDirection="row" columnGap={2}>
              <Button
                key="import"
                onPress={async () => {
                  if (target === undefined || ui.picked.length === 0) {
                    await say($, 'Pick skills and a place to import into.')

                    return
                  }

                  await say($, 'Importing...', true)

                  const note = await importSkills(
                    $,
                    index,
                    ui.picked,
                    target.dir,
                    ui.source,
                  ).catch(() => 'The import failed part way: rescan to see.')

                  await rescan($, options)
                  await set({ picked: [], note })
                }}
              >
                {`Import ${ui.picked.length} picked`}
              </Button>
              <Button
                key="all"
                onPress={() => set({ picked: list.map(skill => skill.name) })}
              >
                Pick all shown
              </Button>
              <Button key="none" onPress={() => set({ picked: [] })}>
                Clear
              </Button>
              <Button
                key="merge"
                onPress={async () => {
                  const split = ui.picked.filter(name => {
                    const skill = index.skills.find(one => one.name === name)

                    return skill !== undefined && isSplit(skill)
                  })

                  if (target === undefined || split.length === 0) {
                    await say($, 'Pick skills whose copies differ (≠) to merge.')

                    return
                  }

                  await $.prompt.submit({
                    text: mergePrompt(index, split, target.dir),
                  })
                  await $.ui.close({ id: PANE })
                }}
              >
                Merge with Claude
              </Button>
            </Box>
          </Box>
        )}
        {ui.note !== '' && (
          <Text color={ui.isBusy ? C.blue : accent}>{ui.note}</Text>
        )}
      </Box>
    )
  })
}
