<template>
  <div class="space-y-2" data-testid="annual-report-placement">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <p class="text-sm text-ink-600">
        לחצו על העמוד במקום שבו הלקוח צריך לחתום, או בחרו מיקום מהרשימה.
      </p>
      <div v-if="pageCount > 1" class="flex items-center gap-2">
        <UButton type="button" size="sm" color="neutral" variant="outline" class="min-h-11" :disabled="page <= 1" @click="setPage(page - 1)">
          הקודם
        </UButton>
        <span class="text-sm text-ink-600" role="status">עמוד {{ page }} מתוך {{ pageCount }}</span>
        <UButton type="button" size="sm" color="neutral" variant="outline" class="min-h-11" :disabled="page >= pageCount" @click="setPage(page + 1)">
          הבא
        </UButton>
      </div>
    </div>
    <div ref="container" class="w-full overflow-hidden rounded-md border border-neutral-200 bg-neutral-100 p-1">
      <p v-if="failed" class="p-4 text-sm text-ink-600" role="status">
        אי אפשר להציג את העמוד כאן. אפשר עדיין לבחור עמוד ומיקום מהרשימה.
      </p>
      <div
        v-show="!failed"
        class="relative mx-auto cursor-crosshair bg-white"
        :style="surfaceStyle"
        @click="place"
      >
        <canvas ref="canvas" class="block h-full w-full" role="img" :aria-label="`עמוד ${page} של הדוח`" />
        <div
          class="pointer-events-none absolute flex items-center justify-center border-2 border-brand-600 bg-brand-50/70 text-xs font-semibold text-brand-800"
          :style="boxStyle"
          aria-hidden="true"
        >
          חתימת הנישום
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
const props = defineProps({
  pdf: { type: Object, default: null },
  page: { type: Number, default: 1 },
  pageCount: { type: Number, default: 0 },
  box: { type: Object, required: true },
})
const emit = defineEmits(['update:page', 'update:box'])

const container = ref(null)
const canvas = ref(null)
const failed = ref(false)
const aspect = ref(1.414)
let renderTask = null
let renderVersion = 0

const surfaceStyle = computed(() => ({ aspectRatio: `1 / ${aspect.value}`, maxWidth: '560px' }))
const boxStyle = computed(() => ({
  left: `${props.box.x * 100}%`,
  top: `${props.box.y * 100}%`,
  width: `${props.box.width * 100}%`,
  height: `${props.box.height * 100}%`,
}))

function setPage(value) {
  emit('update:page', Math.min(Math.max(1, value), props.pageCount || 1))
}

function round(value) {
  return Math.round(value * 10000) / 10000
}

/** Centre the signature box on the click, kept whole inside the page. */
function place(event) {
  const bounds = event.currentTarget.getBoundingClientRect()
  if (!bounds.width || !bounds.height) return
  const x = (event.clientX - bounds.left) / bounds.width
  const y = (event.clientY - bounds.top) / bounds.height
  const { width, height } = props.box
  emit('update:box', {
    width,
    height,
    x: round(Math.min(Math.max(x - width / 2, 0), 1 - width)),
    y: round(Math.min(Math.max(y - height / 2, 0), 1 - height)),
  })
}

function render() {
  const version = ++renderVersion
  if (!props.pdf || typeof props.pdf.getPage !== 'function' || !canvas.value) {
    failed.value = Boolean(props.pdf)
    return Promise.resolve()
  }
  renderTask?.cancel?.()
  return props.pdf.getPage(props.page)
    .then((pdfPage) => {
      if (version !== renderVersion) return null
      const viewport = pdfPage.getViewport({ scale: 1 })
      aspect.value = viewport.height / viewport.width
      const width = Math.min(560, (container.value?.clientWidth || 560) - 8)
      const scale = (width / viewport.width) * Math.min(window.devicePixelRatio || 1, 2)
      const raster = pdfPage.getViewport({ scale })
      canvas.value.width = Math.floor(raster.width)
      canvas.value.height = Math.floor(raster.height)
      renderTask = pdfPage.render({ canvasContext: canvas.value.getContext('2d'), viewport: raster, annotationMode: 0 })
      return renderTask.promise
    })
    .then(() => {
      if (version === renderVersion) failed.value = false
    })
    .catch((error) => {
      if (error?.name !== 'RenderingCancelledException' && version === renderVersion) failed.value = true
    })
}

watch(() => [props.pdf, props.page], () => nextTick(render))
onMounted(() => nextTick(render))
onBeforeUnmount(() => {
  renderVersion++
  renderTask?.cancel?.()
})
</script>
