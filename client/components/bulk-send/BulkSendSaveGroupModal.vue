<template>
  <UModal
    v-model:open="isOpen"
    :title="$t('bulk_send.save_group.title')"
  >
    <template #body>
      <div class="space-y-3">
        <p class="text-sm text-ink-600">
          {{ $t('bulk_send.save_group.body', { count: contacts.length }, contacts.length) }}
        </p>

        <UFormField
          :label="$t('bulk_send.save_group.name')"
          required
        >
          <UInput
            v-model="name"
            :dir="fieldDir(name)"
            autofocus
            class="w-full"
            :placeholder="$t('bulk_send.save_group.name_placeholder')"
            data-testid="bulk-save-group-name"
            @keydown.enter="submit"
          />
        </UFormField>
      </div>
    </template>

    <template #footer>
      <div class="flex justify-end gap-2">
        <UButton
          color="neutral"
          variant="ghost"
          :label="$t('bulk_send.cancel')"
          @click="isOpen = false"
        />
        <UButton
          color="primary"
          :loading="saving"
          :disabled="!name.trim()"
          :label="$t('bulk_send.save_group.submit')"
          data-testid="bulk-save-group-submit"
          @click="submit"
        />
      </div>
    </template>
  </UModal>
</template>

<script setup>
/**
 * Turning a hand-picked selection into a group worth reusing.
 *
 * The reason this exists is the state the page was rebuilt to fix: a workspace
 * with no groups had nothing to send to, and no way from here to make one. The
 * moment a list has been assembled by hand is exactly the moment it is worth
 * keeping, so the offer is made here rather than in the address book.
 */
import { ref, computed, watch } from 'vue'
import { fieldDir } from '~/lib/bidi.js'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  contacts: { type: Array, default: () => [] },
  saving: { type: Boolean, default: false },
})

const emit = defineEmits(['update:modelValue', 'save'])

const name = ref('')

const isOpen = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value),
})

watch(isOpen, (open) => {
  if (open) name.value = ''
})

const submit = () => {
  if (!name.value.trim() || props.saving) return

  emit('save', name.value.trim())
}
</script>
