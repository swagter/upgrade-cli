#!/usr/bin/env node
// Installs 1UP into Claude Code with one command: `npx swagter/upgrade-cli`.
// It runs Claude Code's own installer, at the user scope, so 1UP loads in
// every folder from then on. `--print` shows the command and runs nothing.
const { spawnSync } = require('node:child_process')

const SOURCE = 'swagter/upgrade-cli'
const INSTALL = `claude plugin install 1up --marketplace ${SOURCE}`
const UPDATE = 'claude plugin update 1up@1up'

if (process.argv.includes('--print')) {
  console.log(INSTALL)
  process.exit(0)
}

const run = (command, isShown = true) =>
  spawnSync(command, { shell: true, stdio: isShown ? 'inherit' : 'ignore' })
    .status === 0

if (!run('claude --version', false)) {
  console.error(
    'Claude Code was not found. Install it first: https://claude.com/claude-code',
  )
  process.exit(1)
}

// A second run brings an installed 1UP up to date.
if (run(INSTALL) || run(UPDATE)) {
  console.log(
    [
      '',
      'Thanks for installing 1UP by Jorg Cimperman (https://x.com/jorgcimperman)',
      '',
      'Quick start',
      '  claude              start Claude Code in any folder: 1UP is on',
      '  ? or alt+g          menu: every setting, and the guide',
      '  + or alt+a          attach files',
      '  alt+i               attach a copied picture',
      '  mic or alt+d        talk instead of typing',
      '  paste a Figma link  it becomes a tag, [figma1]',
      '  /agents             run several agents, a tab for each',
      '  /guide              everything else',
    ].join('\n'),
  )
  process.exit(0)
}

console.error(`\n1UP could not be installed. Try it by hand: ${INSTALL}`)
process.exit(1)
