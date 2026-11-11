<template>
  <collapse
    v-model="show"
    class="p-4 w-full border-b"
  >
    <template #title>
      <div class="flex items-center pe-8 gap-x-2">
        <div
          class="me-3"
          :class="{ 'text-blue-600': show, 'text-neutral-500': !show }"
        >
          <slot name="icon" />
        </div>
        <h3
          id="v-step-2"
          class="font-semibold flex-grow me-2"
        >
          {{ name }}
        </h3>
      </div>
    </template>

    <slot />
  </collapse>
</template>

<script>
import Collapse from "~/components/app/Collapse.vue"

export default {
  name: "EditorOptionsPanel",
  components: { Collapse },
  props: {
    name: {
      type: String,
      required: true,
    },
    alreadyOpened: {
      type: Boolean,
      default: false,
    },
  },
  data() {
    return {
      show: this.alreadyOpened,
    }
  },
}
</script>
