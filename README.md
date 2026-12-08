# upgrade-cli

**Power-ups for Claude Code.** An 8-bit set of buttons, tags and meters for the terminal: attach files with a `+`, talk instead of type, keep long links out of your prompt, and see what a session costs.

Press the `?` button above the input, or `alt+g`, for the menu: every choice as a button, and this guide in short. It opens at once, also while Claude is working.

## Install

One command, in any terminal:

```
npx upgrade-cli
```

That is all: upgrade-cli is then on in every folder you start Claude Code in, and greets you with a quick start. Run it again later to update.

The same command adds [Figma's own plugin](https://github.com/figma/mcp-server-guide) (its skills and its connector) if you have no Figma plugin yet; sign in with `/mcp` the first time you use it. To leave it out: `npx upgrade-cli --no-figma`.

No Node on your machine? Claude Code's own installer does the same:

```
claude plugin install 1up --marketplace swagter/upgrade-cli
```

or, at Claude Code's prompt, `/plugin install 1up --marketplace swagter/upgrade-cli`. Installed this way, Figma's plugin is a second line: `claude plugin install figma@claude-plugins-official`.

Works on Windows, macOS and Linux. Made by [Jorg Cimperman](https://x.com/jorgcimperman). upgrade-cli is an independent project: it is not made or endorsed by Anthropic.

## What you get

| | |
| --- | --- |
| **Attach** | A `+` button, file chips and picture previews above the input. Paste a picture with `ctrl+v`. |
| **Link tags** | A pasted Figma link shows as `[figma1]`; Claude still gets the full link. `/shorten` does it for every link. |
| **Mic** | A mic button that turns speech into text in the input. |
| **Usage meter** | Tokens spent and your 5-hour and week limits, under the input. |
| **Look** | Accent and code colors with `/look`, terminal fonts with `/font`. |
| **Skill manager** | Every skill and where it lives, with import and merge. |
| **Agents** | Start several agents from one pane and follow each in its own tab: what it is doing, what it answered, a field to tell it something, a button to stop it. Speak the task or attach files to it. While there are agent tabs, a button next to `?` opens the pane: a green dot while an agent works, a yellow one when a tab has news you have not looked at. |
| **Links to places** | Claude is told to write every output folder, website, and folder it asks you to fill as a link you can click. Turn it off with the `linkRule` option. |
| **Figma skill** | Claude knows how upgrade-cli's `[figma1]` tags map to links, which of Figma's tools and skills to use, and how to connect Figma when it is not. |
| **Agentation skill** | Claude knows what [Agentation](https://www.agentation.com/) is: how to read its feedback, its watch mode, and how to set it up when you ask. Nothing is installed into your project; it is only proposed for React web apps. |
| **Extras** | The pixel mascot, a chime after long tasks, a friendlier question dialog. |

## Commands

| Command | What it does |
| --- | --- |
| `/guide` | Opens the menu on its guide. `/guide text` prints the guide instead. |
| `/attach` | Opens the file picker. `/attach <paths>` attaches by path, `/attach paste` takes the clipboard, `/attach clear` drops everything. |
| `/shorten` | Opens the menu on the link tags. `/shorten figma` (as installed), `/shorten all` and `/shorten off` set them directly. The choice is kept. |
| `/mic` | Starts dictation. `/mic setup` walks through Wispr Flow step by step. `/mic switch` chooses the service; `/mic system`, `/mic wispr` and `/mic builtin` set it directly. |
| `/usage-meter` | Prints the usage meter as a line of text. |
| `/look` | Opens the colors pane. `/look ui orange`, `blue` or `purple` sets the interface's accent and `/look ui lines` dims the prompt lines until you type; `/look code warm`, `ocean`, `violet` or `default` sets the colors of code in replies; `/look reset` undoes it all. |
| `/font` | Picks a terminal font. `/font <name>` sets one by name, `/font reset` puts the old one back. |
| `/skill-manager` | Opens the skills pane. `/skill-manager tree` prints it as text. |
| `/agents` | Opens the agents pane (`/agent-tabs` is the same). The first tab starts an agent: type what it should do and press Enter. Its kind, model and thinking effort can be chosen under the task, and are fine left alone; every agent then has a tab of its own. The left and right arrows switch tabs, `1` to `9` jump to an agent, `n` goes back to the first tab and Enter moves to the field to type in; a click on a tab works too. |
| `/chime` | Plays the chime that marks a finished long task. |

Every one of these runs at once, also while Claude is working: press Enter on the command and it is done there and then, without waiting in the queue for the turn to end. What a command would print shows as a note at the top right instead.

After you press Stop, Claude Code starts nothing a mod asks for until you send a message. An agent started in that moment is held in the agents pane and starts with your next message.

In a field of the agents pane, `↑` and `↓` walk through what you wrote there earlier, as at the main prompt. A line that starts with `/` runs that Claude Code command: the pane suggests names as you type one, and shows what the command printed. Claude Code runs a command a mod asks for once it is idle, so one typed while Claude works waits for that. A picture attached to a task or a message shows as a preview.

Under the task, **mode** sets how the next agent's permission asks are decided: `auto` (the default), `ask`, `accept edits` or `plan`; a press moves it on. An agent takes its mode from its definition, so for a mode other than the session's the pane starts its own General, Explore or Plan agent with that mode; any other kind keeps the session's. The modes that ask nothing and check nothing are not offered.

What was said in a tab scrolls with the wheel, the newest at the bottom. The tabs of agents you started from the pane are kept in the mod's store with the end of their conversations, so after a restart or a crash they are back in the same folder, to read; a tab is kept until you close it. An agent of an earlier session can no longer be written to.

## Shortcuts

| Key | What it does |
| --- | --- |
| `alt+g` | Open the menu and guide. |
| `alt+a` | Open the file picker. |
| `ctrl+v` | Attach the picture or files on the clipboard; text pastes as usual. |
| `alt+i` | Attach the picture on the clipboard. |
| `alt+d` | Start dictation; again to stop. |
| `alt+e` | Open the link tag at the caret back into its full link. |
| `Enter` on an empty input | Send the attachments by themselves. |
| `Backspace` behind a tag | Remove the whole tag. |

Every key can be changed, or turned off by leaving it empty, in the mod's options.

The keys are the same on Windows, macOS and Linux. On a Mac `alt` is the Option key, and the guide, the hints and the installer name it `option+g` there; a shortcut may be written with `alt`, `option`, `opt` or `meta`, and they mean the same key. Cmd and the Windows key never reach a terminal program, so a shortcut written with one is left off rather than bound to the bare letter. Inside the agents pane the keys are plain ones that every keyboard has: the arrows (or `h` / `l`, or `[` / `]`), `1` to `9`, `n` and Enter.

## How the parts behave

### Attachments

Files sit as chips above the input until you send. A picture shows as a small preview; hover it for its name and size, and press the cross to take it off. A pasted or dropped file path becomes a chip instead of text. Up to 20 files of 30 MB each by default.

### Link tags

A long link makes a prompt hard to read, so a pasted Figma link is shown as a short tag. The same frame pasted twice keeps the same number, even though Figma gives every copy a different share token. A tag behaves as one character: arrows step over it and Backspace removes it whole. Click it, or press `alt+e`, to open it back into the link.

With `/shorten all`, every other link gets a tag too, named for its site and numbered per site: `[github1]`, `[github2]`, `[bbc1]`.

### Mic

Three services. The mic uses Claude Code voice unless you choose another with `/mic switch`; nothing is asked on the first press.

- **Claude Code voice** (the default). Claude Code's own `/voice`: the mic turns voice mode on if it is off, and you hold Space to talk. Where this Claude Code has no `/voice`, System is used.
- **System.** On Windows the mod listens with Windows' own speech recognition and puts the text in the input. While it listens the button shows a pause mark; press it to stop and keep what was heard. It also stops when you pause, or after 60 seconds. Windows uses its online recognizer when "Online speech recognition" is on in Settings → Privacy & security → Speech, and the offline one otherwise.
- **Wispr Flow.** Starts Wispr Flow if it is not running, reads the shortcut set in Wispr Flow's own settings and presses it for you: a double tap starts hands-free dictation, and the mic pressed again ends it. Change the shortcut in Wispr Flow and the mic follows.
- **Warming up.** Where the mod listens by itself (Windows), a recognizer takes a moment to start, and what is said before that is lost. The mic button shows a hollow ring while it warms up and a green pause mark once it hears you: speak then. What you say lands phrase by phrase, and a press of the mic ends it.

### Usage meter

The meter shows the tokens spent in this session, then the total since the mod began counting, and a bar each for the 5-hour and week limits. The bars turn amber from 70% and red from 90%. Hover the meter for exact figures. Tokens are counted when a turn ends.

## The menu

Press `?` above the input, or `alt+g`. Every choice is a button, and each is kept across sessions:

- **Mic**: the dictation service.
- **Links**: Figma links (as installed), every link, or off.
- **Chime**: after every task, after long tasks only, or off.
- **Mascot**: on or off.
- **Look, Skills**: open the colors, the font picker and the skill manager.

## Options

Open `/plugin`, choose the mod, and set its options.

| Option | Default | What it does |
| --- | --- | --- |
| Most files per message | 20 | How many files one message can carry. |
| Largest file (MB) | 30 | Larger files are not attached. |
| Controls under the prompt | on | Shows the attach and mic controls. |
| Hide controls while the window is not focused | on | Hides the buttons and labels while another window has the focus. The meter stays. |
| Pasted files become chips | on | A pasted or dropped file path is attached. |
| Mascot size | auto | `small` needs a font with block octants, `blocks` works in every font. |
| Usage meter | on | Shows the meter. |
| Long task (minutes) | 5 | What counts as a long task for the chime. |
| Upgraded question dialog | on | The tinted dialog for multiple-choice questions. |
| Microphone symbol | ● | The character on the mic button. |
| Wispr Flow hotkey | ctrl+win+space | Pressed on Windows only where Wispr Flow's settings name no shortcut. |
| Extra skill folders | none | More folders for `/skill-manager`, separated by semicolons. |

## Windows Terminal and ctrl+v

Windows Terminal keeps `ctrl+v` for itself, so a copied picture never reaches Claude Code. To let the mod see the key, add this to Windows Terminal's `settings.json`:

```json
"actions": [
  { "command": { "action": "sendInput", "input": "\u0016" }, "id": "User.sendCtrlV" }
],
"keybindings": [
  { "id": "User.sendCtrlV", "keys": "ctrl+v" }
]
```

Text still pastes with `ctrl+v` afterwards; the mod reads the clipboard itself. Without this change, use `alt+i` or `/attach paste`.

## macOS

- **Keys.** The shortcuts are written `alt+…`: that is the Option key. In Terminal turn on Settings > Profiles > Keyboard > Use Option as Meta key; in iTerm2 set Settings > Profiles > Keys > Left Option key to Esc+. Claude Code's own `/terminal-setup` does the same.
- **Pictures and files.** `alt+i` or `/attach paste` attaches the picture on the clipboard, or a file copied in Finder. `cmd+v` stays the terminal's own paste.
- **Mic.** Wispr Flow is started through its own link and stays behind the terminal. System dictation is started from the terminal's Edit menu, which macOS allows once your terminal is listed under System Settings > Privacy & Security > Accessibility; until then the mod tells you to press your dictation key.
- **Fonts.** `/font` downloads and installs the font. Ghostty, kitty, Alacritty and the VS Code terminal are switched to it; in Terminal, iTerm2 and Warp you pick it in the terminal's own settings, and the mod says where.

## Wispr Flow on macOS

Run `/mic setup`, or press **Wispr Flow setup** in the menu. Each step has a button that does it for you:

1. **Get Wispr Flow.** Install it from wisprflow.ai, open it once and sign in. *Open Wispr Flow* starts it, or opens its site if it is not installed.
2. **Allow the microphone.** *Open Microphone settings* takes you to System Settings > Privacy & Security > Microphone. Turn on Wispr Flow.
3. **Allow Accessibility.** *Open Accessibility settings* takes you to System Settings > Privacy & Security > Accessibility. Turn on Wispr Flow: this is what lets it type your words into the terminal.
4. **Make it the mic.** *Use Wispr Flow* sets it as the mic's service.
5. **Talk.** Press the mic button or `alt+d`. Press it again to stop, and your words land in the input.

Your terminal itself needs no permission for this. The same guide shows the Windows steps on Windows.

## What works where

The buttons and the meter are drawn in the terminal's fullscreen layout.

| | Windows | macOS | Linux |
| --- | --- | --- | --- |
| Attach, link tags, menu, guide, usage meter, look, skills, chime, mascot | yes | yes | yes |
| File picker | yes | yes | with `zenity` or `kdialog` |
| Picture from the clipboard | yes | yes | with `wl-paste` or `xclip` |
| Picture previews on chips | yes | yes | no |
| Mic: Wispr Flow | yes | yes | where Wispr Flow runs |
| Mic: the mod's own speech capture | yes | no (system dictation instead) | no |
| Fonts: install | yes | yes | yes |
| Fonts: switch the terminal | Windows Terminal, VS Code, Alacritty | Ghostty, kitty, Alacritty, VS Code | Ghostty, kitty, Alacritty, VS Code |

Nothing assumes where things are installed: the home, temporary, settings, font and Claude Code folders are read from the system (`CLAUDE_CONFIG_DIR`, `XDG_CONFIG_HOME`, `XDG_DATA_HOME`, `TMPDIR`, `LOCALAPPDATA` and the like are followed), and Wispr Flow is looked up wherever it was installed.
