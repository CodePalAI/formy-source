/**
 * Formy: geometry + parsing helpers for the "hours only" clock picker.
 *
 * The maths lives here (and not in the component) so the dial can be unit
 * tested without a DOM: every function is pure and works in `HH:mm` space.
 */

const TIME_PARTS_PATTERN = /^(\d{1,2}):(\d{1,2})$/

export const pad2 = (value) => String(value).padStart(2, '0')

/**
 * Parses a stored `HH:mm` string into numeric parts. Anything out of range or
 * unparseable returns null so callers can fall back to "nothing picked yet".
 */
export const parseTimeParts = (value) => {
  if (typeof value !== 'string') return null
  const match = TIME_PARTS_PATTERN.exec(value.trim())
  if (!match) return null

  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null
  if (hours > 23 || minutes > 59) return null

  return { hours, minutes }
}

export const formatTimeParts = (hours, minutes) => `${pad2(hours)}:${pad2(minutes)}`

/** `HH:mm` for the current wall clock time. */
export const currentTimeValue = (date = new Date()) => formatTimeParts(date.getHours(), date.getMinutes())

/** 24h hour -> the 12h dial label plus its meridiem. */
export const to12Hour = (hours24) => ({
  hour: hours24 % 12 === 0 ? 12 : hours24 % 12,
  meridiem: hours24 >= 12 ? 'pm' : 'am'
})

/** 12h dial label + meridiem -> the 24h hour we store. */
export const from12Hour = (hour12, meridiem) => {
  const base = hour12 % 12
  return meridiem === 'pm' ? base + 12 : base
}

/**
 * Position of a dial tick. Angles run clockwise from 12 o'clock so the numbers
 * land where a real clock face puts them, in both LTR and RTL layouts.
 */
export const polarToCartesian = (center, radius, angleDeg) => {
  const angleRad = ((angleDeg - 90) * Math.PI) / 180
  return {
    x: center + radius * Math.cos(angleRad),
    y: center + radius * Math.sin(angleRad)
  }
}

/**
 * Angle (degrees, clockwise from 12 o'clock) of a point relative to the dial
 * center. Always normalised to [0, 360).
 */
export const pointToAngle = (x, y, center) => {
  const dx = x - center
  const dy = y - center
  const angle = (Math.atan2(dx, -dy) * 180) / Math.PI
  return (angle + 360) % 360
}

export const distanceFromCenter = (x, y, center) => Math.hypot(x - center, y - center)

/**
 * Snaps an angle onto one of `steps` evenly spaced slots (0-based index).
 * 60 steps for minutes, 12 for hours.
 */
export const angleToStep = (angle, steps) => Math.round((angle / 360) * steps) % steps

/**
 * Which hour a pointer at (x, y) means. In 24h mode the inner ring carries
 * 13-23 + 00, matching how phone clock pickers behave.
 */
export const hourFromPoint = (x, y, { center, innerRingThreshold, use24Hour }) => {
  const step = angleToStep(pointToAngle(x, y, center), 12)
  const outerHour = step === 0 ? 12 : step

  if (!use24Hour) return outerHour

  const isInner = distanceFromCenter(x, y, center) < innerRingThreshold
  if (!isInner) return outerHour % 12
  return outerHour === 12 ? 12 : outerHour + 12
}

/** Which minute a pointer at (x, y) means, snapped to `step` minutes. */
export const minuteFromPoint = (x, y, { center, step = 1 }) => {
  const minute = angleToStep(pointToAngle(x, y, center), 60)
  const snapped = Math.round(minute / step) * step
  return snapped % 60
}

/** Wraps a value into [0, size) so arrow keys roll over cleanly. */
export const wrapValue = (value, size) => ((value % size) + size) % size
