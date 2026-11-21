import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { TEMPLATE_MEDIA_DIR } from '~/lib/templates/template-media.js'

// A template's tutorial video moves its page's sitemap lastmod, and with it the
// JSON-LD dateModified that reads the same map, when the video lands, when it
// is re-cut and when its captions change. A byte-only re-encode committed with
// the Lastmod-Neutral trailer does not (client/data/templates/README.md).
//
// The lastmod generator dates the page from the commits of its video FILE,
// client/data/templates/videos/<slug>.json. It never reads the captions,
// client/public/video/templates/<slug>.<version>.he.vtt, so a captions change
// dates the page only because it changes the video file too: its cues
// (template-page-files.test.ts) and its bytes.captions (below).

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const captionsDir = TEMPLATE_MEDIA_DIR.replace(/^\//, '')
const roots: string[] = []
const day = (n: number) => `2024-02-${String(n).padStart(2, '0')}T12:00:00.000Z`

type Cue = { start: number, end: number, text: string }

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

// Each committed captions file must be the size its video file records, the
// landscape cut's and the portrait cut's alike (a portrait's captions may be
// left uncommitted: they are not on the page).
function captionsProblems(client: string) {
  const dataDir = join(client, 'data/templates/videos')
  if (!existsSync(dataDir)) return []
  return readdirSync(dataDir).filter(name => name.endsWith('.json')).sort().flatMap((fileName) => {
    const data = JSON.parse(readFileSync(join(dataDir, fileName), 'utf8'))
    return [['media', data.media], ['portrait', data.portrait]].flatMap(([label, cut]) => {
      if (!cut?.captions) return []
      const path = join(client, 'public', captionsDir, cut.captions)
      if (!existsSync(path)) return []
      const size = statSync(path).size
      return cut.bytes?.captions === size
        ? []
        : [`data/templates/videos/${fileName}: ${label}.bytes.captions is ${cut.bytes?.captions ?? 'missing'}, `
          + `but public/${captionsDir}/${cut.captions} has ${size} bytes`]
    })
  })
}

function fixtureRoot() {
  const root = mkdtempSync(join(tmpdir(), 'formy-video-lastmod-'))
  roots.push(root)
  const write = (path: string, text: string) => {
    const destination = join(root, path)
    mkdirSync(dirname(destination), { recursive: true })
    writeFileSync(destination, text)
  }
  const stamp = (seconds: number) => `00:00:${seconds.toFixed(3).padStart(6, '0')}`
  // What the kit's package step writes for one cut: the captions, and the video
  // file naming them, with every older version's captions removed.
  const publish = (slug: string, version: string, cues: Cue[]) => {
    const dir = join(root, 'client/public', captionsDir)
    if (existsSync(dir)) {
      for (const name of readdirSync(dir)) if (name.startsWith(`${slug}.`)) rmSync(join(dir, name))
    }
    const captions = `${slug}.${version}.he.vtt`
    const text = `WEBVTT\n\n${cues.map(cue => `${stamp(cue.start)} --> ${stamp(cue.end)}\n${cue.text}`).join('\n\n')}\n`
    write(`client/public/${captionsDir}/${captions}`, text)
    write(`client/data/templates/videos/${slug}.json`, `${JSON.stringify({
      schema: 1,
      slug,
      version,
      media: {
        video: `${slug}.${version}.mp4`,
        poster: { jpg: `${slug}.${version}.jpg`, webp: `${slug}.${version}.webp`, avif: `${slug}.${version}.avif` },
        captions,
        bytes: { video: 5123456, jpg: 123456, webp: 61234, avif: 40123, captions: Buffer.byteLength(text) },
      },
      cues,
    }, null, 2)}\n`)
  }
  return { root, client: join(root, 'client'), write, publish }
}

// The generator and every module it imports from client/scripts, however
// deep. The data and lib modules it reads are stubbed in the fixture.
function generatorScripts(path = 'scripts/generate-sitemap-lastmod.mjs', found = new Set<string>()) {
  if (found.has(path)) return found
  found.add(path)
  const source = readFileSync(resolve(clientRoot, path), 'utf8')
  for (const [, specifier] of source.matchAll(/^import\s+(?:[^'"]*?\s+from\s+)?['"](\.{1,2}\/[^'"]+)['"]/gm)) {
    const target = relative(clientRoot, resolve(clientRoot, dirname(path), specifier))
    if (target.startsWith('scripts/')) generatorScripts(target, found)
  }
  return found
}

// A git history the real generator replays, as in
// seo-sitemap-lastmod-contract.test.ts.
function historyFixture() {
  const fixture = fixtureRoot()
  const { root, write } = fixture
  for (const path of generatorScripts()) {
    mkdirSync(dirname(join(root, 'client', path)), { recursive: true })
    copyFileSync(resolve(clientRoot, path), join(root, 'client', path))
  }
  write('client/package.json', '{"type":"module"}\n')
  write('.gitignore', 'client/data/seo/lastmod.generated.json\n')
  write('client/lib/seo/indexability-contract.js', `
    export const INDEXABLE_STATIC_MARKETING_PATHS = ['/pricing', '/videos']
    export const staticMarketingPageSources = path => [\`client/pages\${path}.vue\`]
    export const staticMarketingDataSources = path => path === '/videos' ? ['client/data/templates/videos'] : []
    export const INTEGRATION_GUIDE_SOURCES = {}
    export const CHANGELOG_DATA_DIR = 'client/data/changelog'
    export const CHANGELOG_MONTH_FILE_PATTERN = /^(\\d{4}-\\d{2})\\.js$/
    export const changelogMonthSource = slug => \`client/data/changelog/\${slug}.js\`
  `)
  write('client/data/seo/lastmod-neutral-commits.js', 'export const isLastmodNeutralCommit = () => false\n')
  const git = (args: string[], date?: string) => execFileSync('git', [
    '-c', 'user.name=Lastmod fixture', '-c', 'user.email=lastmod-fixture@example.test',
    '-c', `core.hooksPath=${join(root, 'no-hooks')}`, '-c', 'commit.gpgsign=false', ...args,
  ], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ...(date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {}) },
  }).trim()
  git(['init', '-q'])
  const commit = (message: string, n: number) => {
    git(['add', '-A'])
    git(['commit', '-q', '-m', message], day(n))
  }
  // The generator finds the fixture repository from its own path. It runs from
  // the real client, where the test run's NODE_OPTIONS imports resolve.
  const dates = () => {
    execFileSync(process.execPath, [join(root, 'client/scripts/generate-sitemap-lastmod.mjs')], {
      cwd: clientRoot, encoding: 'utf8', timeout: 15000, maxBuffer: 65536,
      env: { ...process.env, FORMY_SITEMAP_LASTMOD_CACHE: 'off' },
    })
    return datesOf('entries')
  }
  // The static pages' dates from the map the last dates() call wrote.
  const datesOf = (layer: 'entries' | 'pages') => {
    const map = JSON.parse(readFileSync(join(root, 'client/data/seo/lastmod.generated.json'), 'utf8'))
    return Object.fromEntries(Object.entries(map[layer] as Record<string, string>)
      .map(([path, iso]) => [path, new Date(iso).toISOString()]))
  }
  return { ...fixture, commit, dates, pages: () => datesOf('pages') }
}

// Each case commits a fixture history and runs the generator on it as a
// subprocess, several times: the unit default of 5 s is too tight for that on
// a loaded machine.
describe('a template video in the sitemap lastmod', { timeout: 30_000 }, () => {
  it('dates its page when it lands, when its captions change and when it is re-cut, not when it is only re-encoded', () => {
    const history = historyFixture()
    for (const slug of ['form-116', 'form-119']) {
      history.write(`client/data/templates/content/${slug}.json`, `${JSON.stringify({ schema: 1, he: { title: `Original ${slug}` } }, null, 2)}\n`)
    }
    history.commit('Publish Form 116 and Form 119', 1)
    expect(history.dates()).toEqual({ '/templates/form-116': day(1), '/templates/form-119': day(1) })

    const cues = [
      { start: 0, end: 2.5, text: 'פותחים את התבנית' },
      { start: 2.5, end: 5, text: 'ממלאים את הפרטים' },
    ]
    history.publish('form-116', 'a1b2c3d4', cues)
    history.commit('Form 116: the tutorial video', 2)
    expect(history.dates()).toEqual({ '/templates/form-116': day(2), '/templates/form-119': day(1) })

    // Captions never change the version (the kit's package step): the same
    // file names, new cues and a new size in the video file.
    const corrected = [cues[0], { ...cues[1], text: 'ממלאים את כל הפרטים' }]
    history.publish('form-116', 'a1b2c3d4', corrected)
    history.commit('Form 116: correct a caption', 3)
    expect(history.dates()).toEqual({ '/templates/form-116': day(3), '/templates/form-119': day(1) })

    // The same cut encoded smaller: new immutable names, the same words.
    history.publish('form-116', 'e5f6a7b8', corrected)
    history.commit('Form 116: re-encode the same cut smaller\n\nLastmod-Neutral: true', 4)
    expect(history.dates()).toEqual({ '/templates/form-116': day(3), '/templates/form-119': day(1) })

    history.publish('form-116', '0c0d0e0f', [...corrected, { start: 5, end: 8, text: 'חותמים ושולחים' }])
    history.commit('Form 116: re-cut with the signing step', 5)
    expect(history.dates()).toEqual({ '/templates/form-116': day(5), '/templates/form-119': day(1) })
    expect(captionsProblems(history.client)).toEqual([])
  })

  it('re-dates /videos, which lists every template video, but not when a video is only re-encoded', () => {
    const history = historyFixture()
    history.write('client/pages/pricing.vue', '<template><main>מחירים</main></template>\n')
    history.write('client/pages/videos.vue', '<template><main>סרטונים</main></template>\n')
    history.commit('Publish the pages', 1)
    history.dates()
    expect(history.pages()).toEqual({ '/pricing': day(1), '/videos': day(1) })

    const cues = [{ start: 0, end: 3, text: 'פותחים את התבנית' }]
    history.publish('form-116', 'a1b2c3d4', cues)
    history.commit('Form 116: the tutorial video', 2)
    history.dates()
    expect(history.pages()).toEqual({ '/pricing': day(1), '/videos': day(2) })

    history.publish('form-116', 'e5f6a7b8', cues)
    history.commit('Form 116: re-encode the same cut smaller\n\nLastmod-Neutral: true', 3)
    history.dates()
    expect(history.pages()).toEqual({ '/pricing': day(1), '/videos': day(2) })
  })

  it('needs a captions change to change the video file too', () => {
    const fixture = fixtureRoot()
    const cues = [{ start: 0, end: 3, text: 'פותחים את התבנית' }]
    fixture.publish('form-116', 'a1b2c3d4', cues)
    const portrait = 'form-116-portrait.0f0f0f0f.he.vtt'
    const dataPath = 'client/data/templates/videos/form-116.json'
    const data = JSON.parse(readFileSync(join(fixture.root, dataPath), 'utf8'))
    fixture.write(dataPath, JSON.stringify({ ...data, portrait: { ...data.media, captions: portrait } }))
    expect(captionsProblems(fixture.client)).toEqual([])

    // Captions edited alone: the generator would never see the change.
    const captions = `client/public/${captionsDir}/form-116.a1b2c3d4.he.vtt`
    const edited = readFileSync(join(fixture.root, captions), 'utf8').replace('פותחים', 'פותחים ומורידים')
    fixture.write(captions, edited)
    fixture.write(`client/public/${captionsDir}/${portrait}`, edited)
    const size = Buffer.byteLength(edited)
    expect(captionsProblems(fixture.client)).toEqual([
      `data/templates/videos/form-116.json: media.bytes.captions is ${data.media.bytes.captions}, but public/${captionsDir}/form-116.a1b2c3d4.he.vtt has ${size} bytes`,
      `data/templates/videos/form-116.json: portrait.bytes.captions is ${data.media.bytes.captions}, but public/${captionsDir}/${portrait} has ${size} bytes`,
    ])
  })
})

describe('committed template captions', () => {
  it('are the size their video file records', () => {
    expect(
      captionsProblems(clientRoot),
      'A captions file changes the page only through its video file: re-package the video, which writes both',
    ).toEqual([])
  })
})
