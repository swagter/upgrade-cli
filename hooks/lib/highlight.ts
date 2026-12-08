import type { CodePalette } from './look'

export type Run = { text: string; color?: string }

const HASH_COMMENTS = new Set([
  'py', 'python', 'sh', 'bash', 'zsh', 'shell', 'yaml', 'yml', 'toml', 'rb',
  'ruby', 'ps1', 'powershell', 'r', 'perl', 'dockerfile', 'makefile', 'ini',
  'conf', 'nix', 'elixir', 'gdscript',
])

const DASH_COMMENTS = new Set(['sql', 'lua', 'haskell', 'hs'])

// Markup and plain text read better in Claude Code's own drawing.
const LEFT_ALONE = new Set([
  '', 'md', 'markdown', 'diff', 'patch', 'html', 'xml', 'svg', 'text', 'txt',
  'plaintext', 'mermaid', 'csv', 'log', 'console', 'output',
])

const KEYWORDS = new Set(
  `const let var function return if else for while do break continue switch
  case default class extends new this super import export from as async await
  try catch finally throw typeof instanceof in of void delete yield static get
  set public private protected readonly interface type enum implements
  namespace declare abstract def lambda pass elif except raise with not and or
  is None True False true false null undefined nil self fn pub mut impl struct
  trait use mod match loop where ref move crate dyn unsafe func package go
  defer chan map range select val fun when object override int float double
  string bool char long short byte unsigned signed sizeof typedef template
  using virtual final end then fi done esac local begin module require include
  echo exit elif foreach until unless`.split(/\s+/),
)

const SQL_KEYWORDS = new Set(
  `select from where insert into values update set delete create table alter
  drop index view join inner left right outer on group by order having limit
  offset union all distinct as and or not null is in like between case when
  then else end primary key foreign references default exists`.split(/\s+/),
)

const STRINGS =
  '"""[\\s\\S]*?"""|\'\'\'[\\s\\S]*?\'\'\'|"(?:\\\\.|[^"\\\\\\n])*"|\'(?:\\\\.|[^\'\\\\\\n])*\'|`(?:\\\\.|[^`\\\\])*`'
const NUMBERS = '\\b(?:0x[\\da-fA-F_]+|\\d[\\d_]*(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)\\b'
const WORDS = '[A-Za-z_$][\\w$]*'

// Colors a block of code: answers its lines, each a list of colored runs, or
// null for a language left to Claude Code's own highlighter.
export const highlight = (
  source: string,
  language: string,
  palette: CodePalette,
): Run[][] | null => {
  if (LEFT_ALONE.has(language) || source.length > 20_000) {
    return null
  }

  const comments = HASH_COMMENTS.has(language)
    ? '#[^\\n]*'
    : DASH_COMMENTS.has(language)
      ? '--[^\\n]*'
      : '\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/'
  const tokens = new RegExp(
    `(${comments})|(${STRINGS})|(${NUMBERS})|(${WORDS})`,
    'g',
  )
  const keywords = language === 'sql' ? SQL_KEYWORDS : KEYWORDS
  const lines: Run[][] = [[]]

  const push = (text: string, color?: string) => {
    text.split('\n').forEach((part, index) => {
      if (index > 0) {
        lines.push([])
      }

      if (part !== '') {
        lines.at(-1)?.push(color === undefined ? { text: part } : { text: part, color })
      }
    })
  }

  let at = 0

  for (const match of source.matchAll(tokens)) {
    const [whole, comment, text, number, word] = match

    push(source.slice(at, match.index))
    at = match.index + whole.length

    if (comment !== undefined) {
      push(whole, palette.comment)
    } else if (text !== undefined) {
      push(whole, palette.text)
    } else if (number !== undefined) {
      push(whole, palette.number)
    } else if (word !== undefined) {
      const isKeyword = keywords.has(
        language === 'sql' ? word.toLowerCase() : word,
      )
      const isCall = source[at] === '('
      const isType = /^[A-Z][a-z]/.test(word)

      push(
        whole,
        isKeyword
          ? palette.keyword
          : isCall
            ? palette.call
            : isType
              ? palette.type
              : undefined,
      )
    }
  }

  push(source.slice(at))

  return lines.length > 600 ? null : lines
}
