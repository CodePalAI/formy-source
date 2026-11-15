#!/usr/bin/env node
// Turns a finished recording run into what the site serves and what the owner
// uploads to YouTube.
//
//   node scripts/how-to-videos/publish.mjs --from ~/formy-videos/run [--only slug,slug]
//
// Writes, per video, under a version taken from the encoded clip's content
// (the asset CDN caches public files as immutable, so a new recording must
// get new URLs; older versions of the same slug are removed):
//   client/public/video/how-to/{slug}.{version}.mp4    720p web encode, fast start
//   client/public/video/how-to/{slug}.{version}.jpg    1280x720 poster and thumbnail
//   client/public/video/how-to/{slug}.{version}.he.vtt
// plus client/data/seo/how-to-videos.timeline.json (duration, chapters and
// captions for the pages and the structured data), and a YouTube upload pack
// outside the repository in {from}/youtube/: the 1080p master, a 1920x1080
// thumbnail, the captions file and a metadata text with title, description,
// chapters and tags.

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { toVtt } from './recorder.mjs'
import { youtubeChapters, youtubeDescription } from './youtube.mjs'

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const { values } = parseArgs({
  options: {
    from: { type: 'string' },
    only: { type: 'string' },
  },
})
if (!values.from) throw new Error('--from <recording directory> is required')

const from = resolve(values.from)
const only = values.only ? new Set(values.only.split(',')) : null
const videoDir = join(clientRoot, 'public/video/how-to')
const captionDir = videoDir
const timelineFile = join(clientRoot, 'data/seo/how-to-videos.timeline.json')
const youtubeDir = join(from, 'youtube')
for (const dir of [videoDir, youtubeDir]) mkdirSync(dir, { recursive: true })

function run(cmd, args) {
  const result = spawnSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] })
  if (result.status !== 0) throw new Error(`${cmd} failed: ${String(result.stderr).slice(-1500)}`)
}

const timeline = existsSync(timelineFile) ? JSON.parse(readFileSync(timelineFile, 'utf8')) : {}
const { scenes } = await import('./scenes.mjs')
const { howToVideoCatalog } = await import('../../data/seo/how-to-videos.catalog.js')
const site = new Map(howToVideoCatalog.map((video) => [video.slug, video]))

for (const scene of scenes) {
  if (only && !only.has(scene.slug)) continue
  const dir = join(from, scene.slug)
  const recorded = JSON.parse(readFileSync(join(dir, 'timeline.json'), 'utf8'))
  const master = join(dir, `${scene.slug}.mp4`)

  // 720p is where the recorded 1.5x UI lands at one image pixel per CSS
  // pixel: as sharp as the product on a laptop, at a fraction of the bytes.
  const encoded = join(videoDir, `${scene.slug}.encoding.mp4`)
  run('ffmpeg', [
    '-y', '-i', master,
    '-vf', 'scale=1280:720:flags=lanczos,format=yuv420p',
    '-c:v', 'libx264', '-preset', 'veryslow', '-crf', '27', '-tune', 'stillimage',
    '-profile:v', 'high', '-level', '4.0', '-g', '60', '-movflags', '+faststart', '-an', encoded,
  ])
  const version = createHash('sha256').update(readFileSync(encoded)).digest('hex').slice(0, 8)
  for (const name of readdirSync(videoDir)) if (name.startsWith(`${scene.slug}.`) && name !== `${scene.slug}.encoding.mp4`) rmSync(join(videoDir, name))
  const web = join(videoDir, `${scene.slug}.${version}.mp4`)
  renameSync(encoded, web)
  run('ffmpeg', ['-y', '-i', join(dir, `${scene.slug}.jpg`), '-vf', 'scale=1280:720', '-q:v', '4', join(videoDir, `${scene.slug}.${version}.jpg`)])
  writeFileSync(join(captionDir, `${scene.slug}.${version}.he.vtt`), toVtt(recorded.cues))

  timeline[scene.slug] = {
    version,
    recordedAt: recorded.recordedAt,
    duration: recorded.duration,
    chapters: recorded.chapters,
    cues: recorded.cues,
  }

  copyFileSync(master, join(youtubeDir, `${scene.slug}.mp4`))
  copyFileSync(join(dir, `${scene.slug}.jpg`), join(youtubeDir, `${scene.slug}.jpg`))
  copyFileSync(join(dir, `${scene.slug}.he.vtt`), join(youtubeDir, `${scene.slug}.he.vtt`))
  const entry = site.get(scene.slug)
  const meta = {
    title: `${scene.title} | Formy`,
    description: youtubeDescription({
      title: scene.title,
      description: entry?.description || scene.subtitle,
      watchUrl: `https://formy.co.il/videos/${scene.slug}`,
      chapters: youtubeChapters(recorded.chapters, recorded.duration),
      related: (entry?.related || []).map((link) => ({ ...link, url: `https://formy.co.il${link.to}` })),
    }),
    tags: entry?.tags || [],
    language: 'he',
    captions: `${scene.slug}.he.vtt`,
    thumbnail: `${scene.slug}.jpg`,
  }
  writeFileSync(join(youtubeDir, `${scene.slug}.json`), `${JSON.stringify(meta, null, 2)}\n`)
  writeFileSync(join(youtubeDir, `${scene.slug}.txt`), `${meta.title}\n\n${meta.description}\n\nתגיות: ${meta.tags.join(', ')}\n`)
  console.log(`✔ ${scene.slug}: web ${Math.round(statSync(web).size / 1024)} KB`)
}

const ordered = Object.fromEntries(scenes.filter((scene) => timeline[scene.slug]).map((scene) => [scene.slug, timeline[scene.slug]]))
writeFileSync(timelineFile, `${JSON.stringify(ordered, null, 2)}\n`)
