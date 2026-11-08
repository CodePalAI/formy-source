#!/usr/bin/env node
// Writes the "Template Video Guides" section of client/public/llms.txt from
// client/data/templates/videos/*.json: one line per template tutorial, its
// title and its template's page, grouped as /videos groups them
// (client/lib/templates/template-video-guides.js).
//
//   node scripts/template-videos/llms-guides.mjs           rewrite the section
//   node scripts/template-videos/llms-guides.mjs --check   fail if it is stale
//
// The section is generated, never edited by hand. A merge that adds a video
// file, or changes a title, reruns this; client/test/unit/template-video-guides.test.ts
// fails until it does. Everything else in llms.txt is left as it is.

import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { TEMPLATE_CONTENT_DIR, TEMPLATE_VIDEOS_DIR, readTemplateContentFiles, readTemplateVideoFiles } from '../../client/lib/templates/template-content-files.mjs'
import { TEMPLATE_VIDEO_GUIDES_ANCHOR, buildTemplateVideoGuides } from '../../client/lib/templates/template-video-guides.js'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
export const LLMS_TXT = join(repoRoot, 'client/public/llms.txt')
export const SITE_ORIGIN = 'https://formy.co.il'
export const LLMS_GUIDES_HEADING = '### Template Video Guides'
// The section goes after this one when llms.txt has none yet.
const PRECEDING_HEADING = '### How-To Videos'
// A section runs to the next heading of its level or above.
const SECTION_END = /^#{1,3} /

const USAGE = `Usage:
  node scripts/template-videos/llms-guides.mjs [--check]
      Rewrite the ${LLMS_GUIDES_HEADING} section of client/public/llms.txt
      from client/data/templates/videos/*.json. With --check, write nothing
      and exit 1 if the section is not what the files make it.`

const linkText = text => String(text).replace(/[[\]\\]/g, character => `\\${character}`)

/**
 * The section, as llms.txt carries it, ending with a blank line. Empty when
 * there is no guide.
 */
export function renderLlmsTemplateVideoGuides({ groups }, { origin = SITE_ORIGIN } = {}) {
  if (!groups.some(group => group.guides.length)) return ''
  const lines = [
    LLMS_GUIDES_HEADING,
    '',
    'Short narrated Hebrew video guides, one per form template, with burned-in captions. Each link is the template\'s page, where its guide plays with chapters and the full Hebrew transcript. '
      + `All of them, grouped by field: ${origin}/videos#${TEMPLATE_VIDEO_GUIDES_ANCHOR}`,
    '',
  ]
  for (const group of groups) {
    if (!group.guides.length) continue
    lines.push(`#### ${group.llmsTitle} (${group.title})`, '')
    for (const guide of group.guides) lines.push(`- [${linkText(guide.title)}](${origin}${guide.path})`)
    lines.push('')
  }
  return `${lines.join('\n')}\n`
}

/**
 * `text` with its guides section replaced by `section`, or, when it has none,
 * with `section` added after the How-To Videos section.
 */
export function updateLlmsText(text, section) {
  const lines = text.split('\n')
  const sectionEnd = from => {
    const index = lines.findIndex((line, at) => at > from && SECTION_END.test(line))
    return index < 0 ? lines.length : index
  }
  const replaced = section ? section.replace(/\n$/, '').split('\n') : []

  let start = lines.indexOf(LLMS_GUIDES_HEADING)
  let end
  if (start >= 0) {
    end = sectionEnd(start)
  }
  else {
    const preceding = lines.indexOf(PRECEDING_HEADING)
    if (preceding < 0) throw new Error(`llms.txt has neither "${LLMS_GUIDES_HEADING}" nor "${PRECEDING_HEADING}" to put it after`)
    start = end = sectionEnd(preceding)
  }
  return [...lines.slice(0, start), ...replaced, ...lines.slice(end)].join('\n')
}

export function templateVideoGuidesFromFiles({ videosDir = TEMPLATE_VIDEOS_DIR, contentDir = TEMPLATE_CONTENT_DIR } = {}) {
  return buildTemplateVideoGuides(readTemplateVideoFiles({ dir: videosDir }), { content: readTemplateContentFiles({ dir: contentDir }) })
}

export function run(argv, { log = console.log, llmsPath = LLMS_TXT, videosDir, contentDir } = {}) {
  const check = argv.includes('--check')
  if (argv.includes('--help') || argv.includes('-h')) {
    log(USAGE)
    return 0
  }
  const unknown = argv.find(arg => arg !== '--check')
  if (unknown) {
    log(`unknown argument ${unknown}\n\n${USAGE}`)
    return 2
  }

  let current
  let next
  try {
    current = readFileSync(llmsPath, 'utf8')
    next = updateLlmsText(current, renderLlmsTemplateVideoGuides(templateVideoGuidesFromFiles({ videosDir, contentDir })))
  }
  catch (error) {
    log(error.message)
    return 1
  }

  if (next === current) {
    log(`${LLMS_GUIDES_HEADING} in client/public/llms.txt is up to date`)
    return 0
  }
  if (check) {
    log(`${LLMS_GUIDES_HEADING} in client/public/llms.txt is stale. Run: node scripts/template-videos/llms-guides.mjs`)
    return 1
  }
  writeFileSync(llmsPath, next)
  log(`wrote ${LLMS_GUIDES_HEADING} to client/public/llms.txt`)
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = run(process.argv.slice(2))
}
