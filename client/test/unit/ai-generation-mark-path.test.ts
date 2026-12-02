import { describe, expect, it } from 'vitest'
import { MARK_CENTER, MARK_PATH, parseMarkPath } from '~/lib/ai-generation/mark-path.js'

describe('the AI generation mark path', () => {
  it('reads the mark as one closed outline of absolute commands', () => {
    const commands = parseMarkPath()

    expect(commands[0]).toEqual({ type: 'M', args: [60, 0] })
    expect(commands.at(-1)).toEqual({ type: 'Z', args: [] })
    expect(commands.filter(command => command.type === 'M')).toHaveLength(1)
    commands.forEach(({ type, args }) => {
      expect(args).toHaveLength({ M: 2, L: 2, C: 6, Z: 0 }[type])
      args.forEach(value => expect(Number.isFinite(value)).toBe(true))
    })
  })

  it('has six arms, so a sixth of a turn lands on the same silhouette', () => {
    // Each arm is a rounded tip (one curve to the tip, one back) between two
    // straight shoulders, so the mark is six arms of two curves each.
    const curves = parseMarkPath().filter(command => command.type === 'C')
    expect(curves).toHaveLength(12)
  })

  it('turns about the centre its consumers draw it around', () => {
    const points = parseMarkPath()
      .filter(command => command.args.length)
      .map(({ args }) => args.slice(-2))
    const xs = points.map(([x]) => x)
    const ys = points.map(([, y]) => y)

    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBe(MARK_CENTER.x)
    expect((Math.min(...ys) + Math.max(...ys)) / 2).toBe(MARK_CENTER.y)
  })

  it('reads negative coordinates and stops at an unknown command', () => {
    expect(parseMarkPath('M-1 -2.5 L3 4 Q1 1 2 2')).toEqual([
      { type: 'M', args: [-1, -2.5] },
      { type: 'L', args: [3, 4] },
    ])
    expect(MARK_PATH.startsWith('M60 0')).toBe(true)
  })
})
