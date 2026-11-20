export function shouldUseInputMask({ enabled, field } = {}) {
  return enabled === true
    && field?.type === 'text'
    && field?.multi_lines !== true
    && field?.secret_input !== true
    && typeof field?.input_mask === 'string'
    && field.input_mask.length > 0
}

const optionDisplayModes = new Set(['text_only', 'text_and_image', 'image_only'])
const optionImageSizes = new Set(['sm', 'md', 'lg'])

export function resolveSelectOptionPresentation({ enabled, field } = {}) {
  if (!enabled) {
    return { mode: 'text_only', size: 'md' }
  }

  return {
    mode: optionDisplayModes.has(field?.option_display_mode) ? field.option_display_mode : 'text_only',
    size: optionImageSizes.has(field?.option_image_size) ? field.option_image_size : 'md',
  }
}

export function mapSelectOptionsForRenderer({ enabled, field } = {}) {
  const type = field?.type
  const options = field?.[type]?.options
  if (!Array.isArray(options)) return []

  return options.map(option => ({
    name: option.name,
    value: option.name,
    ...(enabled && option.image ? { image: option.image } : {}),
  }))
}