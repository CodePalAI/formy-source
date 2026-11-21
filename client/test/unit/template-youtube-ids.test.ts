import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { dataFileText, planYoutubeIds, run, withYoutubeId, youtubeIdFrom } from '../../../scripts/template-videos/set-youtube-ids.mjs'
import { templateVideoFixture } from '../fixtures/template-page-files'

// scripts/template-videos/set-youtube-ids.mjs: the YouTube ids of the
// uploaded template videos, written into their data files.

const ID = 'dQw4w9WgXcQ'
const OTHER_ID = 'AbCdEfGhIj_'

describe('a YouTube id', () => {
  it.each([
    [ID, ID],
    [` ${ID} `, ID],
    [`https://www.youtube.com/watch?v=${ID}&t=3s`, ID],
    [`https://youtube.com/watch?feature=share&v=${ID}`, ID],
    [`https://m.youtube.com/watch?v=${ID}`, ID],
    [`https://youtu.be/${ID}?si=abc`, ID],
    [`https://www.youtube.com/shorts/${ID}`, ID],
    [`https://www.youtube.com/embed/${ID}`, ID],
    [`https://www.youtube-nocookie.com/embed/${ID}`, ID],
    [`https://www.youtube.com/live/${ID}`, ID],
    [`https://studio.youtube.com/video/${ID}/edit`, ID],
  ])('is read from %s', (value, id) => {
    expect(youtubeIdFrom(value)).toBe(id)
  })

  it.each([
    'dQw4w9WgXc',
    'dQw4w9WgXcQQ',
    'dQw4w9WgX!Q',
    `https://vimeo.com/${ID}`,
    `https://www.youtube.com/@formyil`,
    `https://www.youtube.com/watch?v=${ID}x`,
    `javascript:${ID}`,
    '',
    42,
    null,
  ])('is not read from %s', (value) => {
    expect(youtubeIdFrom(value)).toBeNull()
  })
})

describe('the data file with an id', () => {
  it('keeps every other key, and the key order', () => {
    const data = templateVideoFixture('a-template')
    const next = withYoutubeId(data, ID)
    expect(Object.keys(next)).toEqual(Object.keys(data))
    expect(next).toEqual({ ...data, youtubeId: ID })
  })

  it('puts a missing id after the placement, and folds in youtube_id', () => {
    const { youtubeId: _youtubeId, ...withoutId } = templateVideoFixture('a-template')
    expect(Object.keys(withYoutubeId(withoutId, ID)).slice(-3)).toEqual(['placement', 'youtubeId', 'placements'])

    const { placements: _placements, ...aliased } = { ...withoutId, youtube_id: OTHER_ID }
    expect(Object.keys(withYoutubeId(aliased, ID)).slice(-2)).toEqual(['placement', 'youtubeId'])
    expect(withYoutubeId({ ...templateVideoFixture('a-template'), youtube_id: OTHER_ID }, ID)).not.toHaveProperty('youtube_id')
  })
})

describe('writing ids into the data files', () => {
  let dir: string
  const file = (slug: string) => join(dir, `${slug}.json`)
  const write = (slug: string, extra: Record<string, unknown> = {}) =>
    writeFileSync(file(slug), dataFileText(templateVideoFixture(slug, extra)))
  const readData = (slug: string) => JSON.parse(readFileSync(file(slug), 'utf8'))
  const input = (ids: unknown) => {
    const path = join(dir, 'ids.input')
    writeFileSync(path, JSON.stringify(ids))
    return path
  }
  const cli = (...argv: string[]) => {
    const logs: string[] = []
    const code = run(argv, { dir, log: (line: string) => logs.push(line) })
    return { code, logs }
  }

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'formy-youtube-ids-'))
    writeFileSync(join(dir, '.gitkeep'), '')
    write('first-template')
    write('second-template')
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('writes each id, and changes nothing else in the file', () => {
    const before = readFileSync(file('first-template'), 'utf8')
    const { code, logs } = cli(input({ 'first-template': ID, 'second-template': `https://youtu.be/${OTHER_ID}` }))

    expect(code).toBe(0)
    expect(readFileSync(file('first-template'), 'utf8')).toBe(before.replace('"youtubeId": null', `"youtubeId": "${ID}"`))
    expect(readData('second-template').youtubeId).toBe(OTHER_ID)
    expect(logs.at(-1)).toBe('2 set, 0 replaced, 0 removed, 0 unchanged')
  })

  it('is idempotent', () => {
    const ids = input({ 'first-template': ID })
    cli(ids)
    const after = readFileSync(file('first-template'), 'utf8')

    const { code, logs } = cli(ids)
    expect(code).toBe(0)
    expect(readFileSync(file('first-template'), 'utf8')).toBe(after)
    expect(logs).toEqual([`unchanged first-template ${ID}`, '0 set, 0 replaced, 0 removed, 1 unchanged'])
  })

  it('changes or takes off an id only with --replace', () => {
    write('first-template', { youtubeId: ID })

    const refused = cli(input({ 'first-template': OTHER_ID }))
    expect(refused.code).toBe(1)
    expect(refused.logs[0]).toBe(`FAILED    first-template: already has youtubeId ${ID}; pass --replace to change it to ${OTHER_ID}`)
    expect(readData('first-template').youtubeId).toBe(ID)
    expect(cli(input({ 'first-template': null })).code).toBe(1)

    expect(cli('--replace', input({ 'first-template': OTHER_ID })).logs).toContain(`replaced  first-template ${ID} -> ${OTHER_ID}`)
    expect(readData('first-template').youtubeId).toBe(OTHER_ID)
    expect(cli('--replace', input({ 'first-template': null })).logs).toContain(`removed   first-template ${OTHER_ID}`)
    expect(readData('first-template').youtubeId).toBeNull()
  })

  it('writes nothing when any entry is wrong, and says what each is', () => {
    write('third-template', { youtubeId: OTHER_ID })
    const before = readFileSync(file('first-template'), 'utf8')
    const { code, logs } = cli(input({
      'first-template': ID,
      'second-template': 'not-an-id',
      'missing-template': ID,
      '../first-template': ID,
      'fourth-template': OTHER_ID,
    }))

    expect(code).toBe(1)
    expect(readFileSync(file('first-template'), 'utf8')).toBe(before)
    expect(logs).toEqual([
      'FAILED    second-template: "not-an-id" is not an 11-character YouTube id or a YouTube URL of a video',
      'FAILED    missing-template: no video data file client/data/templates/videos/missing-template.json',
      'FAILED    ../first-template: no video data file client/data/templates/videos/../first-template.json',
      'FAILED    fourth-template: no video data file client/data/templates/videos/fourth-template.json',
      '4 failed; no file written',
    ])
  })

  it('never gives two templates one video', () => {
    write('third-template', { youtubeId: OTHER_ID })

    expect(planYoutubeIds({ 'first-template': OTHER_ID }, { dir }).errors)
      .toEqual([`first-template: ${OTHER_ID} is already the video of third-template`])
    expect(planYoutubeIds({ 'first-template': ID, 'second-template': ID }, { dir }).errors)
      .toEqual([`second-template: ${ID} is also given for first-template`])
    // Moving an id between two templates names both.
    expect(planYoutubeIds({ 'third-template': ID, 'first-template': OTHER_ID }, { dir, replace: true }).errors).toEqual([])
  })

  it('reports and writes nothing on a dry run', () => {
    const before = readFileSync(file('first-template'), 'utf8')
    const { code, logs } = cli('--dry-run', input({ 'first-template': ID }))
    expect(code).toBe(0)
    expect(logs).toEqual([`set       first-template ${ID}`, 'dry run: 1 set, 0 replaced, 0 removed, 0 unchanged'])
    expect(readFileSync(file('first-template'), 'utf8')).toBe(before)
  })

  it('takes one JSON object, from a file or stdin', () => {
    expect(planYoutubeIds([ID], { dir }).errors).toEqual(['the input must be one JSON object of slug → YouTube id'])
    expect(cli().code).toBe(2)
    expect(cli('--force', 'ids.json').code).toBe(2)
    expect(cli(join(dir, 'no-such-file.json')).code).toBe(1)

    const logs: string[] = []
    expect(run(['-'], { dir, log: (line: string) => logs.push(line), readStdin: () => JSON.stringify({ 'second-template': ID }) })).toBe(0)
    expect(readData('second-template').youtubeId).toBe(ID)
  })
})
