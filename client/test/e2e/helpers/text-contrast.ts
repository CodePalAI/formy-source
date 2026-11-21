import type { Locator } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { contrastRatio, relativeLuminance } from '../../../lib/forms/readable-text.js'

export async function settleColors(field: Locator) {
  await field.evaluate(async element => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const animations = new Set(element.getAnimations({ subtree: true }))
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      parent.getAnimations().forEach(animation => animations.add(animation))
    }
    await Promise.all(Array.from(animations)
      .filter(animation => animation.effect?.getTiming().iterations !== Infinity)
      .map(animation => animation.finished))
  })
}

export async function measureContrast(text: Locator) {
  const colors = await text.evaluate(element => {
    const drawing = document.createElement('canvas').getContext('2d')
    if (!drawing) throw new Error('The color measurement canvas is unavailable')
    const ancestors: Element[] = []
    for (let parent: Element | null = element; parent; parent = parent.parentElement) ancestors.unshift(parent)
    const styles = ancestors.map(ancestor => getComputedStyle(ancestor))
    let opaqueIndex = -1
    styles.forEach((style, index) => {
      drawing.clearRect(0, 0, 1, 1)
      drawing.fillStyle = style.backgroundColor
      drawing.fillRect(0, 0, 1, 1)
      if (drawing.getImageData(0, 0, 1, 1).data[3] === 255) opaqueIndex = index
    })
    if (opaqueIndex < 0 || styles.some(style => style.opacity !== '1')) {
      throw new Error('The controlled fixture must have an opaque backdrop and no group opacity')
    }
    const visibleLayers = styles.slice(opaqueIndex)
    if (visibleLayers.some(style => style.backgroundImage !== 'none')) {
      throw new Error('The controlled text backdrop must not contain a background image')
    }
    const readColor = () => {
      const [red, green, blue] = drawing.getImageData(0, 0, 1, 1).data
      return `#${[red, green, blue].map(value => value.toString(16).padStart(2, '0')).join('')}`
    }
    drawing.clearRect(0, 0, 1, 1)
    for (const style of visibleLayers) {
      drawing.fillStyle = style.backgroundColor
      drawing.fillRect(0, 0, 1, 1)
    }
    const background = readColor()
    drawing.fillStyle = getComputedStyle(element).color
    drawing.fillRect(0, 0, 1, 1)
    return { background, foreground: readColor(), text: element.textContent }
  })
  const foreground = relativeLuminance(colors.foreground)
  const background = relativeLuminance(colors.background)
  if (foreground === null || background === null) throw new Error('Invalid measured text colors')
  return { ...colors, contrast: contrastRatio(foreground, background) }
}

// The modal surface uses a gradient, so its backdrop cannot be reconstructed
// from ancestor backgroundColor alone. Hide only the glyphs while sampling.
export async function measureRenderedTextContrast(text: Locator) {
  const foreground = await text.evaluate(element => {
    const drawing = document.createElement('canvas').getContext('2d')
    if (!drawing || element.childElementCount || getComputedStyle(element).textShadow !== 'none') {
      throw new Error('Rendered contrast requires a plain, unshadowed text node')
    }
    for (let parent: Element | null = element; parent; parent = parent.parentElement) {
      if (getComputedStyle(parent).opacity !== '1') {
        throw new Error(`Unsettled text ancestor opacity: ${parent.tagName}.${parent.className}`)
      }
    }
    drawing.fillStyle = getComputedStyle(element).color
    drawing.fillRect(0, 0, 1, 1)
    const rgba = Array.from(drawing.getImageData(0, 0, 1, 1).data)
    if (rgba[3] !== 255) throw new Error('Rendered contrast requires an opaque text foreground')
    return { rgba, text: element.textContent }
  })
  const marker = randomUUID()
  const previous = await text.getAttribute('data-contrast-probe')
  await text.evaluate((element, value) => element.setAttribute('data-contrast-probe', value), marker)
  let image: Buffer
  try {
    image = await text.screenshot({
      scale: 'css',
      animations: 'disabled',
      style: `[data-contrast-probe="${marker}"] { color: transparent !important; }`,
    })
  } finally {
    await text.evaluate((element, value) => value === null
      ? element.removeAttribute('data-contrast-probe')
      : element.setAttribute('data-contrast-probe', value), previous)
  }
  const pixels = await text.evaluate(async (_element, data) => {
    const image = new Image()
    image.src = `data:image/png;base64,${data}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const drawing = canvas.getContext('2d')
    if (!drawing) throw new Error('The backdrop measurement canvas is unavailable')
    drawing.drawImage(image, 0, 0)
    return Array.from(drawing.getImageData(0, 0, canvas.width, canvas.height).data)
  }, image.toString('base64'))
  const hex = (rgb: number[]) => `#${rgb.map(value => value.toString(16).padStart(2, '0')).join('')}`
  const color = hex(foreground.rgba.slice(0, 3))
  const luminance = relativeLuminance(color)
  if (luminance === null || !pixels.length) throw new Error('Invalid rendered text colors')
  const backgrounds = new Set<string>()
  for (let index = 0; index < pixels.length; index += 4) {
    if (pixels[index + 3] !== 255) throw new Error('The rendered backdrop is not opaque')
    backgrounds.add(hex(pixels.slice(index, index + 3)))
  }
  let worst = { contrast: Infinity, background: '' }
  for (const background of backgrounds) {
    const value = relativeLuminance(background)
    if (value === null) throw new Error('Invalid rendered backdrop color')
    const contrast = contrastRatio(luminance, value)
    if (contrast < worst.contrast) worst = { contrast, background }
  }
  return { ...worst, foreground: color, text: foreground.text }
}
