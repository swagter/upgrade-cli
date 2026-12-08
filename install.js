#!/usr/bin/env node
// Installs upgrade-cli into Claude Code with one command: `npx upgrade-cli`.
// It runs Claude Code's own installer, at the user scope, so it loads in
// every folder from then on. It then adds Figma's own plugin (its skills and
// its connector) where none is installed; `--no-figma` leaves that out.
// `--print` shows the commands and runs nothing.
const { spawnSync } = require('node:child_process')

const SOURCE = 'swagter/upgrade-cli'
const INSTALL = `claude plugin install 1up --marketplace ${SOURCE}`
const UPDATE = 'claude plugin update 1up@1up'
const FIGMA = 'claude plugin install figma@claude-plugins-official'
const hasFigmaStep = !process.argv.includes('--no-figma')

if (process.argv.includes('--print')) {
  console.log(hasFigmaStep ? `${INSTALL}
${FIGMA}` : INSTALL)
  process.exit(0)
}

// Color where the output is a terminal that takes it: the thanks green,
// the link orange. `NO_COLOR` and a pipe get plain text.
const hasColor = process.stdout.isTTY === true && !process.env.NO_COLOR
const paint = (code, text) =>
  hasColor ? `\u001b[${code}m${text}\u001b[0m` : text

const run = (command, isShown = true) =>
  spawnSync(command, { shell: true, stdio: isShown ? 'inherit' : 'ignore' })
    .status === 0

if (!run('claude --version', false)) {
  console.error(
    'Claude Code was not found. Install it first: https://claude.com/claude-code',
  )
  process.exit(1)
}

// Whether a plugin of this name is installed, from any source.
const hasPlugin = name => {
  const listed = spawnSync('claude plugin list --json', {
    shell: true,
    encoding: 'utf8',
  })

  try {
    return JSON.parse(listed.stdout).some(plugin =>
      String(plugin.id).startsWith(`${name}@`),
    )
  } catch {
    return false
  }
}

// Figma's own plugin, where there is none yet. upgrade-cli works without it, so a
// failure here is said and nothing more.
const addFigma = () =>
  hasPlugin('figma')
    ? 'Figma plugin: already installed.'
    : run(FIGMA)
      ? 'Figma plugin: installed. Run /mcp in Claude Code to sign in to Figma.'
      : `Figma plugin: not added. Any time: ${FIGMA}`

// A second run brings an installed upgrade-cli up to date.
if (run(INSTALL) || run(UPDATE)) {
  const figma = hasFigmaStep ? addFigma() : ''
  // The Alt key of Windows and Linux is the Option key of a Mac.
  const alt = process.platform === 'darwin' ? 'option' : 'alt'
  const rows = [
    ['claude', 'start Claude Code in any folder: upgrade-cli is on'],
    [`? or ${alt}+g`, 'menu: every setting, and the guide'],
    [`+ or ${alt}+a`, 'attach files'],
    [`${alt}+i`, 'attach a copied picture'],
    [`mic or ${alt}+d`, 'talk instead of typing'],
    ['paste a Figma link', 'it becomes a tag, [figma1]'],
    ['/agents', 'run several agents, a tab for each'],
    ['/guide', 'everything else'],
  ]

  console.log(
    [
      '',
      ...(figma === '' ? [] : [figma, '']),
      `${paint('32', 'Thanks for installing upgrade-cli by Jorg Cimperman')} (${paint('38;5;208', 'https://x.com/jorgcimperman')})`,
      '',
      'Quick start',
      ...rows.map(([what, does]) => `  ${what.padEnd(20)}${does}`),
      ...(alt === 'option'
        ? [
            '',
            'Option shortcuts need the terminal to send Option as Meta:',
            '  Terminal: Settings > Profiles > Keyboard > Use Option as Meta key',
            '  iTerm2: Settings > Profiles > Keys > Left Option key: Esc+',
          ]
        : []),
    ].join('\n'),
  )
  process.exit(0)
}

console.error(`\nupgrade-cli could not be installed. Try it by hand: ${INSTALL}`)
process.exit(1)
