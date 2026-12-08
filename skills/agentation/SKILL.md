---
name: agentation
description: What Agentation is and how to work with it. Agentation is a toolbar for React web apps that lets a person click an element in the browser, write a note on it, and hand the note to a coding agent with the element's selector, component and source file. Use when the user names Agentation, pastes Agentation feedback, says "watch mode", asks for a way to point at parts of a web page and give feedback on them, or asks to set Agentation up. Never install it unasked.
---

# Agentation

Agentation (agentation.com, by Benji Taylor, Dennis Jin and Alex Vanderzon) is a
development toolbar for web apps. The person opens their app in the browser,
clicks an element, types what should change, and copies or sends the notes.
Each note arrives with what an agent needs to find the code: a CSS selector
path, the React component tree, the source file where the page exposes it, and
the person's comment. It is text only; there are no screenshots.

This skill is knowledge, not a setup step. Nothing here is installed with 1UP.

## When it fits, and when it does not

It fits a project that is a **React 18+ web app** a person runs in a desktop
browser while developing (Next.js, Remix, Astro with React, Vite + React).

It does not fit, and should not be proposed for:

- a project with no web page: a CLI, a library, a backend, a game, a mobile app
- a web app not built on React
- production: it is a development tool

Before suggesting it, check the project (`package.json` has `react` at 18 or
later, and there is an app a browser opens). If it does not fit, say so in one
line and leave it.

**Install only when the person asks for it.** Adding a dependency and editing
their root component is their decision.

## Reading feedback a person pasted

Pasted Agentation output is markdown, one entry per note. Work through it like
this:

1. Take each note's selector, component names and source file as the address
   of the change. A source file reads `path:line:column` when it is there.
2. Where there is no source file, search the code for the class names,
   `data-testid` values or component names in the note.
3. Make the change the comment asks for, to that element only.
4. Answer note by note: what was changed, and where.

The person chooses how much each note carries: Compact, Standard, Detailed
(adds bounding boxes) or Forensic (adds computed styles). Ask for a more
detailed level when a note is too thin to place.

## Setting it up, when asked

Install it as a development dependency, with the project's own package manager:

```
npm install agentation -D
```

Add the component once, at the root of the app, shown only in development:

```tsx
import { Agentation } from "agentation";

function App() {
  return (
    <>
      <YourApp />
      {process.env.NODE_ENV === "development" && <Agentation />}
    </>
  );
}
```

It needs the DOM, so in a framework that renders on the server it belongs in a
client component. In the browser the toolbar sits at the bottom right; the
person turns it on, clicks an element, writes the note, then copies.

## The MCP server: notes that arrive without pasting

With the server running, notes go from the browser to the agent directly.

```
claude mcp add agentation -- npx -y agentation-mcp server
npx agentation-mcp doctor
```

The first line registers the server with Claude Code (restart or reload MCP
servers after it); the second checks it. `npx agentation-mcp init` is a wizard
that does the same. The server listens on port 4747, and the component has to
be pointed at it as well:

```tsx
<Agentation endpoint="http://localhost:4747" />
```

Its tools:

| Tool | What it does |
| --- | --- |
| `agentation_list_sessions` | lists the open annotation sessions |
| `agentation_get_session` | one session with all its notes |
| `agentation_get_pending` | the notes of one session not yet handled |
| `agentation_get_all_pending` | the same across every session |
| `agentation_acknowledge` | marks a note as seen |
| `agentation_resolve` | marks a note as done, with a summary |
| `agentation_dismiss` | turns a note down, with the reason |
| `agentation_reply` | answers in a note's thread |
| `agentation_watch_annotations` | waits until new notes arrive, then returns them |

**Watch mode.** When the person says "watch mode", call
`agentation_watch_annotations` in a loop. For each note: acknowledge it, make
the change, check it, then resolve it with a one-line summary. Dismiss, with
the reason, a note that cannot or should not be done; reply where a question
has to go back to the person. Keep watching until they say stop.

If these tools are not in the session, the server is not connected: say so and
offer the two commands above, or work from pasted notes.

## Worth knowing

- Notes are kept in the browser's local storage, per page, for seven days.
- Elements inside a cross-origin iframe cannot be inspected.
- Useful props beyond `endpoint`: `onSubmit(output, annotations)` receives what
  Send sends, `webhookUrl` posts note events to a URL, `copyToClipboard={false}`
  turns the clipboard write off, `className` moves the toolbar.
- The licence is PolyForm Shield 1.0.0. Its site says it is free for
  individuals and for companies' internal use; shipping it inside a product
  that is sold means asking its maintainers first.
- The docs are at agentation.com; check them when a detail here looks out of
  date.
