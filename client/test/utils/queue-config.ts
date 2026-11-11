import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect } from 'vitest'

export function queueRetryAfter(): number {
  const source = readFileSync(resolve(__dirname, '../../../api/config/queue.php'), 'utf8')
  const declaration = source.match(/\$retryAfter\s*=\s*filter_var\(\s*env\(\s*'QUEUE_RETRY_AFTER'\s*,\s*(\d+)\s*\)/)

  expect(declaration, 'the shared queue retry interval must declare its environment default').not.toBeNull()

  for (const connection of ['database', 'beanstalkd', 'redis']) {
    const config = source.match(new RegExp(`'${connection}'\\s*=>\\s*\\[([^\\]]*)\\]`))?.[1]

    expect(config, `${connection} must use the shared queue retry interval`)
      .toMatch(/'retry_after'\s*=>\s*\$retryAfter\s*,/)
  }

  return Number(declaration![1])
}
