type RateLimitedResponse = {
  status: () => number
  headers: () => Record<string, string>
}

export async function retryRateLimitedRequest<T extends RateLimitedResponse>(
  send: () => Promise<T>,
  beforeRetry?: () => Promise<void>,
): Promise<T> {
  const response = await send()
  if (response.status() !== 429) return response

  const retryAfter = response.headers()['retry-after']
  if (!/^\d+$/.test(retryAfter ?? '') || Number(retryAfter) > 60) {
    throw new Error(`Fixture HTTP 429 has an unsupported Retry-After: ${retryAfter}`)
  }
  console.info(`Fixture HTTP 429: respecting Retry-After ${retryAfter}s before one retry`)
  await new Promise(resolve => setTimeout(resolve, (Number(retryAfter) + 1) * 1000))
  await beforeRetry?.()
  return send()
}
