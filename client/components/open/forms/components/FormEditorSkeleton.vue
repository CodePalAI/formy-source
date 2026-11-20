<template>
  <!--
    Load-in placeholder for the editor. Its geometry mirrors the real shell —
    344px build pane, framed preview on a canvas, 315px inspector rail — so the
    hand-off to the live editor is a fade rather than a jump.
  -->
  <div :dir="direction" class="relative flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden bg-surface-muted">
    <!-- Navbar Skeleton -->
    <div class="flex h-12 shrink-0 items-center justify-between border-b border-ink-100 bg-white px-4">
      <!-- Back button and title -->
      <div class="flex items-center gap-3">
        <a
          v-if="backButton"
          href="#"
          class="group -m-1 ms-2 flex rounded-md p-1 text-sm font-semibold text-brand-700 hover:bg-brand-50"
          @click.prevent="$emit('go-back')"
        >
          <Icon
            :name="backIcon"
            class="me-1 h-5 w-5 text-brand-700 transition-transform ltr:group-hover:-translate-x-0.5 rtl:group-hover:translate-x-0.5"
          />
        </a>
        <USkeleton v-else class="h-9 w-9 rounded-lg" />
        <USkeleton class="h-6 w-32 rounded-md" />
      </div>

      <!-- Save button -->
      <USkeleton class="h-9 w-20 rounded-lg" />
    </div>

    <!-- Main content area -->
    <div class="relative flex min-h-0 w-full flex-1 overflow-hidden border-t border-ink-100 bg-surface-sunken">
      <!-- Build pane skeleton (start edge) -->
      <div class="relative w-full shrink-0 overflow-hidden bg-white md:w-[344px] md:border-e md:border-ink-100">
        <div class="flex h-[60px] items-center gap-2 border-b border-ink-100 px-3">
          <USkeleton class="h-10 flex-1 rounded-xl" />
          <USkeleton class="h-10 w-10 rounded-xl" />
        </div>
        <div class="space-y-3 p-4">
          <USkeleton class="h-[176px] w-full rounded-2xl" />
          <USkeleton class="h-[52px] w-full rounded-2xl" />
        </div>
      </div>

      <!-- Center preview area skeleton -->
      <div class="hidden min-w-0 flex-1 flex-col px-5 pb-5 pt-5 md:flex lg:px-7 lg:pb-7 lg:pt-6">
        <div class="edge-clip relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-edge bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_24px_48px_-32px_rgba(15,23,42,0.42)]">
          <div class="flex h-11 shrink-0 items-center justify-between border-b border-ink-100 px-3">
            <USkeleton class="h-8 w-40 rounded-lg" />
            <USkeleton class="h-8 w-8 rounded-lg" />
          </div>

          <div class="flex-1 overflow-y-auto p-6">
            <div class="mx-auto max-w-lg space-y-6">
              <div class="space-y-2">
                <USkeleton class="h-8 w-3/4" />
                <USkeleton class="h-4 w-full" />
              </div>

              <div class="space-y-4">
                <div class="space-y-2">
                  <USkeleton class="h-4 w-24" />
                  <USkeleton class="h-10 w-full rounded-lg" />
                </div>

                <div class="space-y-2">
                  <USkeleton class="h-4 w-32" />
                  <USkeleton class="h-10 w-full rounded-lg" />
                </div>

                <div class="space-y-2">
                  <USkeleton class="h-4 w-28" />
                  <USkeleton class="h-24 w-full rounded-lg" />
                </div>
              </div>

              <USkeleton class="h-10 w-32 rounded-lg" />
            </div>
          </div>
        </div>
      </div>

      <!-- Inspector rail skeleton (end edge) -->
      <div class="hidden w-[315px] shrink-0 flex-col border-s border-ink-100 bg-white xl:flex">
        <div class="flex h-[60px] shrink-0 items-center justify-between gap-2 border-b border-ink-100 px-4">
          <USkeleton class="h-5 w-24 rounded-md" />
          <USkeleton class="h-5 w-16 rounded-md" />
        </div>
        <div class="space-y-4 p-4">
          <USkeleton class="h-4 w-40" />
          <div class="grid grid-cols-2 gap-2">
            <USkeleton v-for="i in 6" :key="i" class="h-[74px] w-full rounded-xl" />
          </div>
          <USkeleton class="h-12 w-full rounded-xl" />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
const { direction, isRtl } = useAppDirection()

// Define props
defineProps({
  backButton: {
    type: Boolean,
    default: true
  }
})

// Define emits
defineEmits(['go-back'])

const backIcon = computed(() => isRtl.value ? 'heroicons:arrow-right-20-solid' : 'heroicons:arrow-left-20-solid')
</script> 