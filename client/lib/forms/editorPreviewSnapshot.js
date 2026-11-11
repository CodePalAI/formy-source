const isPlainObject = value => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

const uniqueItemsById = items => {
  const keyedItems = new Map()

  for (const item of items) {
    if (!isPlainObject(item) || item.id === null || item.id === undefined) return null
    const key = String(item.id)
    if (keyedItems.has(key)) return null
    keyedItems.set(key, item)
  }

  return keyedItems
}

const reconcileValue = (target, source) => {
  if (Array.isArray(target) && Array.isArray(source)) {
    return reconcileArray(target, source)
  }
  if (isPlainObject(target) && isPlainObject(source)) {
    return reconcileObject(target, source)
  }
  return source
}

const reconcileArray = (target, source) => {
  const targetById = uniqueItemsById(target)
  const sourceById = uniqueItemsById(source)
  const canMatchById = targetById !== null && sourceById !== null

  const nextItems = source.map((sourceItem, index) => {
    const currentItem = canMatchById
      ? targetById.get(String(sourceItem.id))
      : target[index]
    return reconcileValue(currentItem, sourceItem)
  })

  const hasSameItems = target.length === nextItems.length
    && nextItems.every((item, index) => Object.is(item, target[index]))
  if (!hasSameItems) {
    target.splice(0, target.length, ...nextItems)
  }

  return target
}

const reconcileObject = (target, source) => {
  for (const key of Object.keys(target)) {
    if (!Object.hasOwn(source, key)) {
      delete target[key]
    }
  }

  for (const [key, sourceValue] of Object.entries(source)) {
    const targetValue = target[key]
    const nextValue = reconcileValue(targetValue, sourceValue)
    if (!Object.is(nextValue, targetValue)) {
      target[key] = nextValue
    }
  }

  return target
}

export const reconcilePreviewSnapshot = (target, source) => reconcileObject(target, source)
