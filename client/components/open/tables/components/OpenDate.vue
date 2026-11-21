<template>
  <span class="text-sm text-neutral-900" v-if="valueIsObject">
    <template v-if="value[0]"><span dir="ltr">{{ formattedDate(value[0]) }}</span></template>
    <template v-if="value[1]"><b class="mx-2">{{ $t('common.to') }}</b><span dir="ltr">{{ formattedDate(value[1]) }}</span></template>
  </span>
  <span class="text-sm text-neutral-900" v-else>
    <!--
      `dd/MM/yyyy HH:mm` is two numeric runs; inside an RTL cell the bidi
      algorithm swaps them and the time renders before the date. Isolating the
      formatted value as LTR keeps the cell RTL-aligned but the value readable.
    -->
    <span dir="ltr">{{ formattedDate(value) }}</span>
  </span>
</template>

<script setup>
import { format } from 'date-fns'
import he from 'date-fns/locale/he/index.js'
import { default as _has } from 'lodash/has'
import { formatTimeOnlyValue } from '~/lib/forms/time-only.js'
import { resolveDateTimeFormat } from '~/lib/forms/date-format.js'
import { parseTimestamp } from '~/lib/timestamps.js'

const props = defineProps({
  property: {
    required: true
  },
  value: {
    required: true
  }
})

const valueIsObject = computed(() => {
  if (typeof props.value === 'object' && props.value !== null) {
    return true
  }
  return false
})

const formattedDate = (val) => {
  if (!val) return ''
  const timeFormat = _has(props.property, 'time_format') ? props.property.time_format : '24'
  if (props.property?.time_only) {
    return formatTimeOnlyValue(val, timeFormat)
  }
  if (props.property?.id === 'created_at') {
    const date = parseTimestamp(val)
    return date ? format(date, resolveDateTimeFormat(props.property), { locale: he }) : ''
  }
  try {
    return format(new Date(val), resolveDateTimeFormat(props.property), { locale: he })
  } catch {
    return ''
  }
}
</script>
