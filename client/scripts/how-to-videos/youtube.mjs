// YouTube metadata for the how-to videos: the description text and a chapter
// list that YouTube accepts.

const clock = (seconds) => {
  const total = Math.floor(seconds)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

// YouTube shows chapters only when the list starts at 0:00, has at least three
// entries in ascending order, and every chapter lasts at least ten seconds.
// A chapter shorter than that is folded into the one before it; if fewer than
// three remain, no list is better than one YouTube ignores.
export function youtubeChapters(chapters, duration) {
  const merged = []
  chapters.forEach((chapter, index) => {
    const end = index + 1 < chapters.length ? chapters[index + 1].start : duration
    const previous = merged.at(-1)
    if (previous && (end - chapter.start < 10 || chapter.start - previous.start < 10)) {
      previous.end = end
      return
    }
    merged.push({ start: index === 0 ? 0 : chapter.start, end, title: chapter.title })
  })
  const last = merged.at(-1)
  if (last && last.end - last.start < 10 && merged.length > 1) {
    merged.at(-2).end = last.end
    merged.pop()
  }
  return merged.length >= 3 ? merged.map(({ start, title }) => ({ time: clock(start), start, title })) : []
}

export function youtubeDescription({ title, description, watchUrl, chapters, related = [] }) {
  const lines = [description, '', `הסרטון, התמליל והקישורים: ${watchUrl}`]
  if (chapters.length) {
    lines.push('', 'פרקים:', ...chapters.map((chapter) => `${chapter.time} ${chapter.title}`))
  }
  if (related.length) {
    lines.push('', 'עוד ב-Formy:', ...related.map((link) => `${link.label}: ${link.url}`))
  }
  lines.push('', `${title} — הדרכה קצרה בעברית מתוך Formy, מערכת לטפסים דיגיטליים וחתימות. https://formy.co.il`)
  return lines.join('\n')
}
