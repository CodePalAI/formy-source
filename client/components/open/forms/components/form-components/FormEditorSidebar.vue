<template>
  <editor-right-sidebar
    width-class="md:max-w-[21rem]"
    :show="isOpen"
    :resizable="true"
    :aria-label="panelLabel"
    @close="closePanel"
  >
    <VForm
      size="sm"
      @submit.prevent=""
    >
      <transition
        name="editor-sidebar-swap"
      >
        <form-field-edit
          v-if="showEditFieldSidebar"
          :key="editFieldIndex"
        />
        <add-form-block
          v-else-if="showAddFieldSidebar"
        />
      </transition>
    </VForm>
  </editor-right-sidebar>
</template>

<style scoped>
.editor-sidebar-swap-enter-from {
  opacity: 0;
  transform: translateY(4px);
}
.editor-sidebar-swap-enter-active {
  transition:
    opacity 200ms cubic-bezier(0.32, 0.72, 0, 1),
    transform 240ms cubic-bezier(0.32, 0.72, 0, 1);
  transition-delay: 60ms;
}
.editor-sidebar-swap-enter-to {
  opacity: 1;
  transform: translateY(0);
}
.editor-sidebar-swap-leave-from {
  opacity: 1;
}
.editor-sidebar-swap-leave-active {
  transition: opacity 120ms cubic-bezier(0.4, 0, 1, 1);
}
.editor-sidebar-swap-leave-to {
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .editor-sidebar-swap-enter-active,
  .editor-sidebar-swap-leave-active {
    transition: opacity 100ms linear;
    transition-delay: 0ms;
  }
  .editor-sidebar-swap-enter-from,
  .editor-sidebar-swap-leave-to {
    transform: none;
  }
}
</style>

<script>
import { computed, onBeforeUnmount, onMounted, watch } from "vue"
import { isStorageFlagEnabled } from "~/lib/browser/safe-storage"
import { useWorkingFormStore } from "../../../../../stores/working_form"
import { storeToRefs } from 'pinia'
import EditorRightSidebar from "../../../editors/EditorRightSidebar.vue"
import FormFieldEdit from "../../fields/FormFieldEdit.vue"
import AddFormBlock from "./AddFormBlock.vue"

export default {
  name: "FormEditorSidebar",
  components: { EditorRightSidebar, AddFormBlock, FormFieldEdit },
  props: {},
  setup() {
    const workingFormStore = useWorkingFormStore()

    const isEditorDebugEnabled = () => {
      if (!import.meta.client) return false

      const queryFlag = String(new URLSearchParams(window.location.search).get('editorDebug') || '').toLowerCase()
      if (queryFlag === '0' || queryFlag === 'false') return false

      return import.meta.dev ||
        queryFlag === '1' ||
        queryFlag === 'true' ||
        isStorageFlagEnabled('local', 'formy:editor-debug')
    }

    const logSidebarEvent = (event, payload = {}, level = 'info') => {
      if (!isEditorDebugEnabled()) return

      const logger = typeof console[level] === 'function' ? console[level] : console.info
      logger('[editor:sidebar-wrapper]', {
        event,
        at: new Date().toISOString(),
        showAddFieldSidebar: workingFormStore.showAddFieldSidebar,
        showEditFieldSidebar: workingFormStore.showEditFieldSidebar,
        selectedFieldIndex: workingFormStore.selectedFieldIndex,
        ...payload,
      })
    }
    
    const { t } = useI18n()
    const editFieldIndex = computed(() => workingFormStore.selectedFieldIndex)
    const form = storeToRefs(workingFormStore).content
    const showEditFieldSidebar = computed(() => workingFormStore.showEditFieldSidebar)
    const showAddFieldSidebar = computed(() => workingFormStore.showAddFieldSidebar)

    watch(
      () => [showAddFieldSidebar.value, showEditFieldSidebar.value, editFieldIndex.value],
      (next, prev) => {
        logSidebarEvent('state-changed', {
          previous: {
            showAddFieldSidebar: prev?.[0] ?? null,
            showEditFieldSidebar: prev?.[1] ?? null,
            selectedFieldIndex: prev?.[2] ?? null,
          },
          next: {
            showAddFieldSidebar: next?.[0] ?? null,
            showEditFieldSidebar: next?.[1] ?? null,
            selectedFieldIndex: next?.[2] ?? null,
          },
        }, 'debug')
      },
      { immediate: true }
    )

    watch(
      () => form.value?.id,
      (next, prev) => {
        logSidebarEvent('form-id-changed', {
          previousFormId: prev ?? null,
          nextFormId: next ?? null,
        })
      },
      { immediate: true }
    )

    onMounted(() => {
      logSidebarEvent('mounted')
    })

    onBeforeUnmount(() => {
      logSidebarEvent('beforeUnmount')
    })
    
    // The store now handles setting the page automatically in openSettingsForField
    
    // Names the panel for assistive tech while it acts as a modal dialog on
    // narrow viewports, and drives the scrim / Escape close path.
    const panelLabel = computed(() => showEditFieldSidebar.value
      ? t('editor.field_panel.panel_subtitle')
      : t('editor.field_panel.add_field'))
    const closePanel = () => workingFormStore.closeAllSidebars()

    return {
      workingFormStore,
      editFieldIndex,
      form,
      showEditFieldSidebar,
      showAddFieldSidebar,
      panelLabel,
      closePanel,
    }
  },
  data() {
    return {}
  },
  computed: {
    isOpen() {
      return this.form !== null && (this.showEditFieldSidebar || this.showAddFieldSidebar)
    },
  },
  watch: {},
  mounted() {},
  methods: {},
}
</script>
