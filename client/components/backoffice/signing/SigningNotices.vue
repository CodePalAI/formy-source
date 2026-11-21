<template>
  <SigningSection
    id="notices"
    :title="label('notices.title')"
    :description="label('notices.description')"
    data-testid="signing-notices"
  >
    <div>
      <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
        {{ label('notices.current') }}
      </h3>
      <template v-if="active.length">
        <article
          v-for="notice in active"
          :key="notice.id"
          class="mt-2 rounded-lg border p-3"
          :class="LEVEL_PANEL[notice.level] || LEVEL_PANEL.info"
          data-testid="active-notice"
        >
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <UBadge
                :color="LEVEL_COLOR[notice.level] || 'info'"
                variant="subtle"
                size="sm"
              >
                {{ enumLabel('notice_level', notice.level) }}
              </UBadge>
              <span
                v-if="notice.posted_at"
                class="text-xs text-neutral-500"
                :title="absolute(notice.posted_at)"
              >{{ label('notices.posted', { time: relative(notice.posted_at, now) }) }}</span>
            </div>
            <div
              v-if="canClear"
              class="flex items-center gap-2"
            >
              <SigningProtectedHint class="hidden sm:inline-flex" />
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-heroicons-eye-slash"
                :loading="pending"
                @click="clear(notice)"
              >
                {{ label('notices.clear') }}
              </UButton>
            </div>
          </div>
          <p
            v-if="notice.message_he"
            class="mt-2 text-sm text-neutral-900 dark:text-neutral-100"
            dir="rtl"
            lang="he"
          >
            {{ notice.message_he }}
          </p>
          <p
            v-if="notice.message_en"
            class="mt-1 text-sm text-neutral-600 dark:text-neutral-400"
            dir="ltr"
            lang="en"
          >
            {{ notice.message_en }}
          </p>
        </article>
      </template>
      <p
        v-else
        class="mt-2 text-sm text-neutral-500"
      >
        {{ label('notices.none_active') }}
      </p>
    </div>

    <form
      class="rounded-lg border border-neutral-200 p-3 sm:p-4 dark:border-neutral-800"
      @submit.prevent="submitNotice"
    >
      <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
        {{ label('notices.compose_title') }}
      </h3>
      <div class="mt-3 grid gap-4 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_minmax(0,1fr)]">
        <UFormField
          :label="label('notices.level')"
          required
        >
          <USelect
            v-model="form.level"
            :items="levelOptions"
            class="w-full"
          />
        </UFormField>
        <UFormField
          :label="label('notices.message_he')"
          :help="`${form.message_he.length}/500`"
          required
        >
          <UTextarea
            v-model="form.message_he"
            dir="rtl"
            lang="he"
            :rows="3"
            :maxlength="500"
            autoresize
            class="w-full"
          />
        </UFormField>
        <UFormField
          :label="label('notices.message_en')"
          :help="`${form.message_en.length}/500`"
          required
        >
          <UTextarea
            v-model="form.message_en"
            dir="ltr"
            lang="en"
            :rows="3"
            :maxlength="500"
            autoresize
            class="w-full"
          />
        </UFormField>
      </div>
      <div class="mt-4 flex flex-wrap items-center justify-end gap-3">
        <SigningProtectedHint />
        <UButton
          icon="i-heroicons-megaphone"
          :disabled="!canPost"
          :loading="pending"
          @click="submitNotice"
        >
          {{ label('notices.post') }}
        </UButton>
      </div>
    </form>

    <div v-if="showHistory">
      <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
        {{ label('notices.history') }}
      </h3>
      <ul
        v-if="history.length"
        class="mt-2 divide-y divide-neutral-100 rounded-lg border border-neutral-200 dark:divide-neutral-900 dark:border-neutral-800"
      >
        <li
          v-for="notice in history"
          :key="notice.id"
          class="px-3 py-2.5 text-sm"
        >
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500">
            <span class="font-medium text-neutral-700 dark:text-neutral-300">{{ enumLabel('notice_level', notice.level) }}</span>
            <span
              v-if="notice.posted_at"
              :title="absolute(notice.posted_at)"
            >{{ label('notices.posted', { time: absolute(notice.posted_at) }) }}</span>
            <span
              v-if="notice.cleared_at"
              :title="absolute(notice.cleared_at)"
            >{{ label('notices.cleared', { time: absolute(notice.cleared_at) }) }}</span>
          </div>
          <p
            class="mt-1 text-neutral-800 dark:text-neutral-200"
            dir="rtl"
            lang="he"
          >
            {{ notice.message_he }}
          </p>
        </li>
      </ul>
      <p
        v-else
        class="mt-2 text-sm text-neutral-500"
      >
        {{ label('notices.empty') }}
      </p>
    </div>
  </SigningSection>
</template>

<script setup>
import { computed, reactive } from 'vue'
import SigningProtectedHint from './SigningProtectedHint.vue'
import SigningSection from './SigningSection.vue'
import { activeNotices } from '~/lib/signing/admin-signing-service.js'

const props = defineProps({
  notices: { type: Array, default: () => [] },
  currentNotice: { type: Object, default: null },
  showHistory: { type: Boolean, default: true },
  canClear: { type: Boolean, default: true },
  pending: { type: Boolean, default: false },
  post: { type: Function, required: true },
  clear: { type: Function, required: true },
  now: { type: Number, default: () => Date.now() },
})

const LEVELS = ['info', 'degraded', 'paused']
const LEVEL_COLOR = { info: 'info', degraded: 'warning', paused: 'error' }
const LEVEL_PANEL = {
  info: 'border-sky-200 bg-sky-50/60 dark:border-sky-900 dark:bg-sky-950/20',
  degraded: 'border-amber-200 bg-amber-50/70 dark:border-amber-900 dark:bg-amber-950/20',
  paused: 'border-red-200 bg-red-50/60 dark:border-red-900 dark:bg-red-950/20',
}
const { label, enumLabel, absolute, relative } = useSigningServiceFormat()

const form = reactive({ level: 'info', message_he: '', message_en: '' })
const levelOptions = computed(() => LEVELS.map(value => ({ label: enumLabel('notice_level', value), value })))
const canPost = computed(() => Boolean(form.level && form.message_he.trim() && form.message_en.trim()))

// Emergency contacts cannot list notices, but the status payload still carries
// the one shown to signers, so they can see and take down what they posted.
const active = computed(() => {
  const listed = activeNotices(props.notices)
  if (listed.length) return listed
  return props.currentNotice ? [props.currentNotice] : []
})
const history = computed(() => props.notices.filter(notice => notice.cleared_at))

function submitNotice() {
  if (!canPost.value) return
  const payload = { level: form.level, message_he: form.message_he.trim(), message_en: form.message_en.trim() }
  return Promise.resolve(props.post(payload)).then((ok) => {
    if (!ok) return
    form.level = 'info'
    form.message_he = ''
    form.message_en = ''
  })
}
</script>
