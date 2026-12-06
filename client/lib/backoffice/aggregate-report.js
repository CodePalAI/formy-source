/** Download only an already validated/projected aggregate, never an arbitrary API response. */
export function downloadAggregateJson(aggregate, filename) {
  const blob = new Blob([JSON.stringify(aggregate, null, 2)], { type: 'application/json;charset=utf-8' })
  const link = document.createElement('a')
  const url = URL.createObjectURL(blob)
  try {
    link.href = url
    link.download = filename
    document.body.appendChild(link)
    link.click()
  } finally {
    link.remove()
    URL.revokeObjectURL(url)
  }
}
