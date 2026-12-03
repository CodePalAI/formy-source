import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { TEMPLATE_COVER_VARIANTS, templateCoverBasenames } from '~/lib/templates/template-cover.js'
import { validateTemplateCover } from '~/lib/templates/template-page-validation.js'
import {
  buildCover,
  COVER_XMP,
  coverDataFile,
  coverVersion,
  DIGITAL_SOURCE_TYPE,
  encodeCommands,
  fitQuality,
  ladderFor,
  masterProblems,
  missingTools,
  parseArgs,
  resizeCommand,
  run,
  runTool,
} from '../../../scripts/template-videos/build-cover.mjs'

// scripts/template-videos/build-cover.mjs: what it checks, which commands it
// runs and what it writes, against stub encoders; then once for real when the
// encoders are installed.

const SLUG = 'synthetic-template-with-cover'
const ALT = 'אישה מחייכת מחזיקה טלפון ליד שולחן עבודה מואר בשמש של בוקר'
const GOOD_MASTER = { format: 'PNG', width: 2560, height: 1440, colorspace: 'sRGB', opaque: 'True', icc: 'sRGB IEC61966-2.1' }
const OK = { code: 0, stdout: '', stderr: '' }

type Exec = (command: string, args: string[]) => { code: number, stdout: string, stderr: string }

// Encoders that write `sizeFor(key, quality)` bytes where a real one would
// write the file, so a build's choices can be steered and checked.
function stubTools({
  sizeFor = (_key: string, quality: number) => 1000 + quality,
  identify = 'PNG|2560|1440|sRGB|True',
  icc = 'sRGB IEC61966-2.1',
  missing = [] as string[],
} = {}) {
  const calls: Array<[string, string[]]> = []
  const encoded = (output: string) => {
    const [, key, quality] = basename(output).match(/^(\w+)-q(\d+)\./)!
    writeFileSync(output, Buffer.alloc(sizeFor(key, Number(quality)), `${key}${quality}`))
    return OK
  }
  const exec: Exec = (command, args) => {
    calls.push([command, args])
    if (missing.includes(command)) return { code: 127, stdout: '', stderr: `${command}: not found` }
    if (args[0] === '-version' || args[0] === '--version') return { code: 0, stdout: `${command} 1.0`, stderr: '' }
    if (command === 'magick' && args[0] === 'identify') return { code: 0, stdout: identify, stderr: '' }
    if (command === 'magick' && args.includes('%[icc:description]')) return { code: 0, stdout: icc, stderr: '' }
    const scaled = args.find(arg => arg.startsWith('PNG24:'))
    if (command === 'magick' && scaled) {
      writeFileSync(scaled.slice('PNG24:'.length), 'png')
      return OK
    }
    if (command === 'magick' || command === 'avifenc') return encoded(args.at(-1)!)
    if (command === 'cwebp') return encoded(args[args.indexOf('-o') + 1])
    if (command === 'webpmux') {
      copyFileSync(args[args.indexOf('-o') - 1], args[args.indexOf('-o') + 1])
      return OK
    }
    return { code: 1, stdout: '', stderr: `unexpected ${command}` }
  }
  return { exec, calls }
}

let dir: string
let master: string
let out: string
let dataDir: string
let contentDir: string
let lines: string[]
const log = (line: string) => { lines.push(line) }
// A build of SLUG into the test's directories; `alt` null gives no --alt.
const options = (alt: string | null = ALT) => ({
  ...parseArgs([SLUG, '--master', master, '--out', out, '--data-dir', dataDir, ...(alt === null ? [] : ['--alt', alt])]),
  contentDir,
})
const dataPath = () => join(dataDir, `${SLUG}.json`)

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'formy-cover-test-'))
  master = join(dir, 'master.png')
  writeFileSync(master, 'master')
  out = join(dir, 'out')
  dataDir = join(dir, 'covers')
  contentDir = join(dir, 'no-content')
  lines = []
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('arguments', () => {
  it('reads a build', () => {
    expect(parseArgs([SLUG, '--master', 'm.png', '--alt', ALT, '--out', 'o', '--data-dir', 'd', '--json'])).toMatchObject({
      slug: SLUG, master: 'm.png', alt: ALT, altFile: null, out: 'o', dataDir: 'd', dryRun: false, json: true,
    })
    expect(parseArgs([SLUG, '--master', 'm.png', '--alt-file', 'alt.txt', '--dry-run'])).toMatchObject({ altFile: 'alt.txt', alt: null, out: null, dryRun: true })
    expect(parseArgs(['--help']).help).toBe(true)
  })

  it('refuses a build it cannot do', () => {
    expect(() => parseArgs(['--master', 'm.png', '--out', 'o'])).toThrow('give the template slug')
    expect(() => parseArgs(['Form-101', '--master', 'm.png', '--out', 'o'])).toThrow('"Form-101" is not a template slug')
    expect(() => parseArgs([SLUG, '--out', 'o'])).toThrow('--master is required')
    expect(() => parseArgs([SLUG, '--master', 'm.png'])).toThrow('--out is required')
    expect(() => parseArgs([SLUG, '--master', 'm.png', '--out', 'o', '--alt', ALT, '--alt-file', 'a.txt'])).toThrow('give --alt or --alt-file, not both')
    expect(() => parseArgs([SLUG, '--master', '--out', 'o'])).toThrow('--master needs a value')
    expect(() => parseArgs([SLUG, '--master', 'm.png', '--out', 'o', '--quality', '90'])).toThrow('unknown option --quality')
    expect(() => parseArgs([SLUG, 'form-101', '--master', 'm.png', '--out', 'o'])).toThrow(`one slug at a time; got "${SLUG}" and "form-101"`)
  })
})

describe('the master', () => {
  it('passes as a 16:9 opaque sRGB PNG of 2560x1440', () => {
    expect(masterProblems(GOOD_MASTER)).toEqual({ errors: [], warnings: [] })
    expect(masterProblems({ ...GOOD_MASTER, icc: '' })).toEqual({ errors: [], warnings: [] })
    expect(masterProblems({ ...GOOD_MASTER, colorspace: 'Gray' })).toEqual({ errors: [], warnings: [] })
  })

  it('may be smaller, down to 2048x1152, with a note', () => {
    expect(masterProblems({ ...GOOD_MASTER, width: 2048, height: 1152 })).toEqual({
      errors: [],
      warnings: ['the master is 2048x1152, under 2560x1440: record any upscale in the provenance'],
    })
  })

  it('fails for every way it can be wrong', () => {
    const errors = (master: Partial<typeof GOOD_MASTER>) => masterProblems({ ...GOOD_MASTER, ...master }).errors
    expect(errors({ format: 'JPEG' })).toEqual(['the master is JPEG, not a PNG'])
    expect(errors({ width: 2560, height: 1920 })).toEqual(['the master is 2560x1920, not 16:9'])
    expect(errors({ width: 1920, height: 1080 })).toEqual(['the master is 1920x1080, under the 2048x1152 minimum'])
    expect(errors({ colorspace: 'CMYK' })).toEqual(['the master is in CMYK; export it as sRGB'])
    expect(errors({ icc: 'Display P3' })).toEqual(['the master carries the ICC profile "Display P3"; export it as sRGB'])
    expect(errors({ opaque: 'False' })).toEqual(['the master has transparent pixels; flatten it onto its background'])
    expect(errors({ width: 0, height: 0 })).toEqual(['the master has no readable size'])
  })
})

describe('the encoding', () => {
  it('tries each file\'s qualities from the best down, and stops at the first that fits', () => {
    const tried: number[] = []
    expect(fitQuality([80, 70, 60], 100, (quality) => { tried.push(quality); return quality + 30 })).toEqual({ quality: 70, size: 100, fits: true })
    expect(tried).toEqual([80, 70])
    expect(fitQuality([80, 70], 10, quality => quality)).toEqual({ quality: 70, size: 70, fits: false })
    for (const variant of TEMPLATE_COVER_VARIANTS) {
      const ladder = ladderFor(variant)
      expect(ladder.length, variant.key).toBeGreaterThan(3)
      expect([...ladder].sort((a, b) => b - a), variant.key).toEqual(ladder)
    }
  })

  it('crops the centre of the master to each size, then writes each format with the provenance and nothing else', () => {
    expect(resizeCommand('m.png', 's.png', { width: 640, height: 360 })).toEqual(['magick', ['m.png[0]', '-filter', 'Lanczos', '-resize', '640x360^', '-gravity', 'center', '-extent', '640x360', '-strip', 'PNG24:s.png']])
    const io = { input: 'in.png', output: 'out', quality: 70, xmp: 'p.xmp', scratch: 'raw.webp' }
    const [[jpgTool, jpg]] = encodeCommands('jpg', io)
    expect(jpgTool).toBe('magick')
    expect(jpg).toEqual(expect.arrayContaining(['-strip', '-interlace', 'JPEG', '-quality', '70', '-profile', 'p.xmp']))
    expect(encodeCommands('webp', io)).toEqual([
      ['cwebp', ['-quiet', '-q', '70', '-m', '6', '-sharp_yuv', '-metadata', 'none', 'in.png', '-o', 'raw.webp']],
      ['webpmux', ['-set', 'xmp', 'p.xmp', 'raw.webp', '-o', 'out']],
    ])
    const [[avifTool, avif]] = encodeCommands('avif', io)
    expect(avifTool).toBe('avifenc')
    expect(avif).toEqual(expect.arrayContaining(['-q', '70', '--ignore-icc', '--ignore-exif', '--xmp', 'p.xmp']))
    expect(() => encodeCommands('png', io)).toThrow('no encoder for png')
    expect(COVER_XMP).toContain(`Iptc4xmpExt:DigitalSourceType="${DIGITAL_SOURCE_TYPE}"`)
    expect(COVER_XMP.startsWith('<?xpacket begin="\uFEFF"')).toBe(true)
  })

  it('versions the seven files by their bytes, in order', () => {
    const files = TEMPLATE_COVER_VARIANTS.map(variant => Buffer.from(variant.key))
    expect(coverVersion(files)).toMatch(/^[0-9a-f]{8}$/)
    expect(coverVersion(files)).toBe(coverVersion(files.map(file => Buffer.from(file))))
    expect(coverVersion([...files].reverse())).not.toBe(coverVersion(files))
  })

  it('writes the data file with its keys and sizes in the contract\'s order', () => {
    const bytes = { og: 7, jpg640: 6, webp640: 5, avif640: 4, jpg: 3, webp: 2, avif: 1 }
    const text = coverDataFile({ slug: SLUG, version: 'c0ffee12', alt: ALT, bytes })
    expect(text.endsWith('}\n')).toBe(true)
    const data = JSON.parse(text)
    expect(Object.keys(data)).toEqual(['schema', 'slug', 'version', 'alt', 'bytes'])
    expect(Object.keys(data.bytes)).toEqual(['avif', 'webp', 'jpg', 'avif640', 'webp640', 'jpg640', 'og'])
    expect(validateTemplateCover(data, { slug: SLUG })).toEqual({ errors: [], warnings: [] })
  })
})

describe('a build', () => {
  it('writes the seven files at the best quality within budget, named by their bytes, and the data file', () => {
    const tools = stubTools({ sizeFor: (key, quality) => (key === 'jpg' ? (quality >= 78 ? 230_000 : 200_000) : 1000 + quality) })
    const { code, summary } = buildCover(options(), { exec: tools.exec, log })
    expect(code).toBe(0)
    expect(summary.errors).toEqual([])
    expect(summary.warnings).toEqual([])
    expect(Object.fromEntries(summary.files.map(file => [file.key, file.quality]))).toEqual({ avif: 62, webp: 80, jpg: 74, avif640: 62, webp640: 80, jpg640: 82, og: 84 })

    const names = templateCoverBasenames(SLUG, summary.version)
    expect(readdirSync(out).sort()).toEqual(Object.values(names).sort())
    const written = TEMPLATE_COVER_VARIANTS.map(variant => readFileSync(join(out, names[variant.key])))
    expect(summary.version).toBe(coverVersion(written))
    const bytes = Object.fromEntries(TEMPLATE_COVER_VARIANTS.map((variant, index) => [variant.key, written[index].length]))
    expect(readFileSync(dataPath(), 'utf8')).toBe(coverDataFile({ slug: SLUG, version: summary.version, alt: ALT, bytes }))
    expect(summary.upload).toMatch(/^node scripts\/template-videos\/upload-media\.mjs /)
    expect(summary.upload.split(' ').slice(2)).toHaveLength(7)

    // One scaled copy per size, then one encode per tried quality.
    expect(tools.calls.filter(([, args]) => args.some(arg => arg.startsWith('PNG24:')))).toHaveLength(3)
    expect(tools.calls.filter(([command, args]) => command === 'avifenc' && args.includes('-q'))).toHaveLength(2)
    // jpg tried three qualities; jpg640 and og fit at their first.
    expect(tools.calls.filter(([command, args]) => command === 'magick' && args.includes('-profile'))).toHaveLength(3 + 1 + 1)
  })

  it('changes nothing when run again', () => {
    const first = buildCover(options(), { exec: stubTools().exec, log })
    const data = readFileSync(dataPath(), 'utf8')
    lines = []
    const second = buildCover(options(), { exec: stubTools().exec, log })
    expect(second.code).toBe(0)
    expect(second.summary.version).toBe(first.summary.version)
    expect(readFileSync(dataPath(), 'utf8')).toBe(data)
    expect(lines.some(line => line.includes(`${SLUG}.json unchanged`))).toBe(true)
  })

  it('writes nothing on a dry run', () => {
    const { code, summary } = buildCover({ ...parseArgs([SLUG, '--master', master, '--alt', ALT, '--data-dir', dataDir, '--dry-run']), contentDir }, { exec: stubTools().exec, log })
    expect(code).toBe(0)
    expect(summary.version).toMatch(/^[0-9a-f]{8}$/)
    expect(summary.files.every(file => file.path === null)).toBe(true)
    expect(summary.upload).toBeNull()
    expect(existsSync(dataPath())).toBe(false)
    expect(lines.at(-1)).toContain('(dry run: nothing written)')
  })

  it('refuses to replace a file of another build under the same name', () => {
    const { summary } = buildCover(options(), { exec: stubTools().exec, log })
    const name = join(out, templateCoverBasenames(SLUG, summary.version).webp)
    writeFileSync(name, 'another build')
    const again = buildCover(options(), { exec: stubTools().exec, log })
    expect(again.code).toBe(1)
    expect(again.summary.errors).toEqual([`${name} exists with other bytes; not overwriting it`])
    expect(readFileSync(name, 'utf8')).toBe('another build')
  })

  it('keeps a file over its budget with a warning, and fails an og:image past the limit', () => {
    const over = buildCover(options(), { exec: stubTools({ sizeFor: (key, quality) => (key === 'avif' ? 100_001 : 1000 + quality) }).exec, log })
    expect(over.code).toBe(0)
    expect(over.summary.warnings).toEqual(['avif is 100.0 KB at quality 42, over its 100.0 KB budget'])
    expect(over.summary.files[0]).toMatchObject({ key: 'avif', quality: 42, overBudget: true })

    rmSync(out, { recursive: true, force: true })
    rmSync(dataDir, { recursive: true, force: true })
    const og = buildCover(options(), { exec: stubTools({ sizeFor: (key, quality) => (key === 'og' ? 300_001 : 1000 + quality) }).exec, log })
    expect(og.code).toBe(1)
    expect(og.summary.errors).toEqual(['og is 300.0 KB at quality 60, over its 250.0 KB budget and the 300.0 KB limit: simplify the master'])
    expect(existsSync(out)).toBe(false)
    expect(existsSync(dataPath())).toBe(false)
  })

  it('checks the alt before it runs anything', () => {
    const tools = stubTools()
    const { code, summary } = buildCover(options('אישה עם טלפון'), { exec: tools.exec, log })
    expect(code).toBe(1)
    expect(summary.errors).toEqual(['alt is 13 characters; it must be 30-120'])
    expect(tools.calls).toEqual([])
  })

  it('keeps the alt of the data file it rebuilds, and needs one when there is none', () => {
    const missing = buildCover(options(null), { exec: stubTools().exec, log })
    expect(missing.code).toBe(2)
    expect(missing.summary.errors[0]).toMatch(/^--alt is required: .* has no alt to reuse$/)

    mkdirSync(dataDir, { recursive: true })
    writeFileSync(dataPath(), JSON.stringify({ schema: 1, slug: SLUG, version: '00000000', alt: ` ${ALT} `, bytes: {} }))
    const rebuilt = buildCover(options(null), { exec: stubTools().exec, log })
    expect(rebuilt.code).toBe(0)
    expect(rebuilt.summary.alt).toBe(ALT)
    expect(JSON.parse(readFileSync(dataPath(), 'utf8')).alt).toBe(ALT)
  })

  it('reads the alt from a file', () => {
    const altFile = join(dir, 'alt.txt')
    writeFileSync(altFile, `${ALT}\n`)
    const { code, summary } = buildCover({ ...parseArgs([SLUG, '--master', master, '--alt-file', altFile, '--out', out, '--data-dir', dataDir]), contentDir }, { exec: stubTools().exec, log })
    expect(code).toBe(0)
    expect(summary.alt).toBe(ALT)
  })

  it('names the encoders that are not installed', () => {
    const tools = stubTools({ missing: ['cwebp', 'avifenc'] })
    const { code, summary } = buildCover(options(), { exec: tools.exec, log })
    expect(code).toBe(1)
    expect(summary.errors).toEqual(['cwebp is not installed (brew install webp)', 'avifenc is not installed (brew install libavif)'])
    expect(missingTools(tools.exec).map(tool => tool.name)).toEqual(['cwebp', 'avifenc'])
  })

  it('refuses a master that is missing or is not a 16:9 sRGB PNG', () => {
    expect(buildCover({ ...options(), master: join(dir, 'nope.png') }, { exec: stubTools().exec, log }).summary.errors).toEqual([`${join(dir, 'nope.png')}: no such file`])
    const jpeg = buildCover(options(), { exec: stubTools({ identify: 'JPEG|2560|1440|sRGB|True' }).exec, log })
    expect(jpeg.code).toBe(1)
    expect(jpeg.summary.errors).toEqual(['the master is JPEG, not a PNG'])
    expect(jpeg.summary.master).toMatchObject({ width: 2560, height: 1440, bytes: 'master'.length })
    expect(buildCover(options(), { exec: stubTools({ icc: 'Display P3' }).exec, log }).summary.errors)
      .toEqual(['the master carries the ICC profile "Display P3"; export it as sRGB'])
  })

  it('asks about a slug the catalog does not have', () => {
    mkdirSync(contentDir)
    const unknown = buildCover(options(), { exec: stubTools().exec, log })
    expect(unknown.summary.warnings).toEqual([expect.stringMatching(new RegExp(`has no ${SLUG}\\.json: is the slug right\\?$`))])
    writeFileSync(join(contentDir, `${SLUG}.json`), '{}')
    expect(buildCover(options(), { exec: stubTools().exec, log }).summary.warnings).toEqual([])
  })
})

describe('the command line', () => {
  it('prints its usage, refuses bad arguments and prints a JSON summary', () => {
    expect(run(['--help'], { log })).toBe(0)
    expect(lines.join('\n')).toContain('Usage:')
    lines = []
    expect(run(['--master', master], { log })).toBe(2)
    expect(lines[0]).toContain('give the template slug')

    let printed = ''
    const code = run([SLUG, '--master', master, '--alt', ALT, '--data-dir', dataDir, '--dry-run', '--json'], { exec: stubTools().exec, stdout: (text: string) => { printed += text }, log })
    expect(code).toBe(0)
    expect(JSON.parse(printed)).toMatchObject({ ok: true, slug: SLUG, alt: ALT, dryRun: true, errors: [] })
  })
})

// The encoders this machine has, if it has all four.
const encodersInstalled = missingTools(runTool).length === 0

describe.skipIf(!encodersInstalled)('with the real encoders', () => {
  // The width and height an AVIF declares, from its image spatial extents box.
  const avifSize = (bytes: Buffer) => {
    const at = bytes.indexOf('ispe')
    return `AVIF ${bytes.readUInt32BE(at + 8)} ${bytes.readUInt32BE(at + 12)}`
  }

  it('builds a valid cover from a 16:9 master, the same one each time', () => {
    const made = runTool('magick', ['-size', '2048x1152', 'gradient:#1d4ed8-#f59e0b', '-fill', '#0f172a', '-draw', 'circle 1024,576 1024,300', '-alpha', 'off', `PNG24:${master}`])
    expect(made.code, made.stderr).toBe(0)

    const first = buildCover(options(), { log })
    expect(first.summary.errors).toEqual([])
    expect(first.code).toBe(0)
    expect(first.summary.warnings).toEqual(['the master is 2048x1152, under 2560x1440: record any upscale in the provenance'])

    for (const file of first.summary.files) {
      const bytes = readFileSync(file.path)
      expect(bytes.length, file.name).toBe(file.bytes)
      const size = file.format === 'avif'
        ? avifSize(bytes)
        : runTool('magick', ['identify', '-format', '%m %w %h', `${file.path}[0]`]).stdout.trim()
      expect(size, file.name).toBe(`${{ avif: 'AVIF', webp: 'WEBP', jpg: 'JPEG' }[file.format]} ${file.width} ${file.height}`)
      expect(bytes.includes(DIGITAL_SOURCE_TYPE), `${file.name} says how it was made`).toBe(true)
      expect(bytes.includes('Exif\0\0'), `${file.name} has no EXIF`).toBe(false)
    }

    const data = JSON.parse(readFileSync(dataPath(), 'utf8'))
    expect(validateTemplateCover(data, { slug: SLUG })).toEqual({ errors: [], warnings: [] })
    expect(data.version).toBe(coverVersion(first.summary.files.map(file => readFileSync(file.path))))

    const second = buildCover(options(), { log })
    expect(second.code).toBe(0)
    expect(second.summary.version).toBe(first.summary.version)
  }, 60_000)
})
