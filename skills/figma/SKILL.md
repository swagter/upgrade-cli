---
name: figma
description: How to work with Figma from Claude Code when 1UP is installed. Use when the user pastes a figma.com link or a 1UP link tag such as [figma1], asks to build, check or change something "from Figma" or "in Figma", mentions a Figma file, frame, component, variable or FigJam board, or asks how to connect Figma. Covers reading 1UP's link tags, using Figma's own tools and skills when they are connected, and what to do when they are not.
---

# Figma with 1UP

Figma's own plugin for Claude Code is what talks to Figma: a connector (an MCP
server at `https://mcp.figma.com/mcp`) and a set of skills, all named
`figma:…`. 1UP's installer adds that plugin when it is missing. This skill is
the short map around it: how 1UP shows Figma links, which tool to reach for,
and what to do when Figma is not connected.

## 1UP's link tags

A Figma link pasted into the prompt is shown as a tag, `[figma1]`, `[figma2]`,
so the prompt stays readable. The full link is not lost: it arrives beside the
message, in a note that lists each tag with its link. So:

- Treat `[figma1]` as the link the note gives for it. Never ask the user to
  paste the link again when the note has it.
- The same frame pasted twice keeps the same number.
- Say "the frame in [figma1]" back to the user rather than repeating a long
  link.

## Reading a Figma link

- `figma.com/design/<fileKey>/<name>?node-id=<a>-<b>`: the node id is `a:b`
  (the `-` becomes `:`).
- `figma.com/design/<fileKey>/branch/<branchKey>/…`: use the branch key as the
  file key.
- `figma.com/board/<fileKey>/…`: a FigJam board.
- `figma.com/slides/<fileKey>/…`, `figma.com/make/<key>/…`: Slides and Make
  files.

A link with a `node-id` points at one frame or component: work on that node,
not the whole file.

## When Figma's tools are connected

Tools named `mcp__…figma…__…` in the session mean the connector is on. Then:

1. Load the matching `figma:` skill before the tool it belongs to. The plugin
   says which is required: `figma:figma-design-to-code` before reading a
   design to implement it, `figma:figma-use` before any write into a file,
   `figma:figma-generate-diagram` before a diagram, `figma:figma-create-new-file`
   before a new file.
2. Design to code: read the node's design context and a screenshot, then adapt
   it to this project. Reuse the project's own components, tokens and styling
   approach; what Figma returns is a reference, not code to paste.
3. Code to design, or editing a file: follow the plugin's skills step by step;
   they carry rules that are easy to get wrong from memory.
4. Check the result against the screenshot before saying it matches.

## When they are not connected

Say so in one line and give the way in; do not guess at a design from its link
or its name.

- The plugin, with the connector and the skills:

  ```
  claude plugin install figma@claude-plugins-official
  ```

- Or the connector alone:

  ```
  claude mcp add --transport http figma https://mcp.figma.com/mcp
  ```

Then `/mcp` in Claude Code to sign in to Figma, and a restart of the session
if the tools do not show up. Install it only when the user asks or agrees.

Without the connector there is still honest work to do: the user can paste a
screenshot (1UP attaches a copied picture with `ctrl+v` or `alt+i`) or export
the frame, and the design can be built from that.

## Worth knowing

- The connector acts as the signed-in person: it sees the files they can see,
  and a write needs edit access to the file.
- Link tags are a 1UP setting: `/shorten figma` (the default), `/shorten all`
  for every link, `/shorten off`. `alt+e` opens the tag under the caret back
  into its link.
