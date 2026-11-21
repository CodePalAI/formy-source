export function getChoiceNavigationIndex(key, currentIndex, {
  count,
  direction = 'ltr',
  wrap = true,
  isDisabled = () => false,
}) {
  const steps = {
    ArrowDown: 1,
    ArrowUp: -1,
    ArrowRight: direction === 'rtl' ? -1 : 1,
    ArrowLeft: direction === 'rtl' ? 1 : -1,
    Home: 1,
    End: -1,
  }
  const step = steps[key]
  if (typeof step !== 'number') return null
  if (count < 1) return -1

  let from = currentIndex
  if (key === 'Home' || key === 'End') {
    from = key === 'Home' ? -1 : count
    wrap = false
  } else if (from < 0 || from >= count) {
    from = step > 0 ? -1 : count
  }

  for (let hop = 1; hop <= count; hop++) {
    let index = from + step * hop
    if (wrap) {
      index = ((index % count) + count) % count
    } else if (index < 0 || index >= count) {
      return currentIndex >= 0 && currentIndex < count && !isDisabled(currentIndex)
        ? currentIndex
        : -1
    }
    if (!isDisabled(index)) return index
  }
  return -1
}
