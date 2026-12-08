import type { On, PluginOptions } from 'claude-code'

import { flagOption } from '../lib/format'

// A rule 1UP adds to what Claude is told: a place named in an answer is a
// link, so the person opens it with one click instead of finding it by hand.
export const LINK_RULE_ID = '1up:links'

export const LINK_RULE = [
  '# Places are links',
  'Whenever what you tell the person names a place they may want to open, write it as a link they can click:',
  '- A folder or file that holds your output (something you created, saved, exported, built or changed for them): a Markdown link to its full absolute path, `[name](file:///absolute/path)`, with forward slashes and each space written as %20. Where the output is several files, link the folder that holds them.',
  '- A website or page (one you made, started, deployed or are pointing them to): its full URL, with http:// or https://, as a Markdown link.',
  '- A folder you ask the person to put files or data into: link that folder the same way, and create it first if it does not exist.',
  'Link a place once in a message, where it is first named. Link only what exists: never make up a path or an address.',
].join('\n')

export const registerRules = (on: On, options: PluginOptions): void => {
  if (!flagOption(options, 'linkRule', true)) {
    return
  }

  // Added last, on the side of the prompt that is the session's own.
  on('prompt.compose', async (_$, e, next) => {
    const composed = await next(e)

    return composed.sections.some(one => one.id === LINK_RULE_ID)
      ? composed
      : {
          ...composed,
          sections: [
            ...composed.sections,
            { id: LINK_RULE_ID, text: LINK_RULE, scope: 'session' as const },
          ],
        }
  })
}
