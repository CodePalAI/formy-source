<template>
  <div class="space-y-6">
    <!-- Header -->
    <div class="surface-panel-soft flex flex-col flex-wrap items-start justify-between gap-4 rounded-xl border border-ink-100/90 p-5 sm:flex-row sm:items-center">
      <div>
        <h3 class="text-lg font-medium text-ink-900">גישה ל-API</h3>
        <p class="mt-1 text-sm text-ink-500">
          ניהול API Access Tokens לצורך גישה תוכניתית.
        </p>
      </div>

      <div class="flex shrink-0 items-center gap-2">
        <UButton
          label="יצירת API Access Token חדש"
          icon="i-heroicons-plus"
          :loading="loading"
          @click="accessTokenModal = true"
        />
      </div>
    </div>

    <!-- Tokens List -->
    <div class="space-y-4">
      <div v-if="tokens?.length === 0 && !loading" class="surface-panel-soft rounded-xl border border-dashed border-ink-200/90 py-12 text-center">
        <UIcon
          name="i-heroicons-key"
          class="w-12 h-12 text-ink-400 mx-auto mb-4"
        />
        <h4 class="text-lg font-medium text-ink-900 mb-2">
          אין עדיין API Access Tokens
        </h4>
        <p class="text-ink-500 mb-4">
          צרו את ה-API Access Token הראשון כדי להתחיל להשתמש ב-API באופן תוכניתי.
        </p>
        <UButton
          label="יצירת ה-API Access Token הראשון"
          icon="i-heroicons-plus"
          @click="accessTokenModal = true"
        />
      </div>

      <UTable
        v-if="tokens?.length > 0"
        v-model:column-pinning="columnPinning"
        :data="tokens"
        :columns="tableColumns"
        :loading="loading"
        class="w-full"
      >
        <template #name-cell="{ row: { original: item } }">
          <span class="font-semibold">{{ item.name }}</span>
        </template>

        <template #abilities-cell="{ row: { original: item } }">
          <AbilitiesBadges :abilities="item.abilities" />
        </template>

        <template #actions-cell="{ row: { original: item } }">
          <div class="flex justify-end">
            <UButton
              color="error"
              variant="soft"
              icon="i-heroicons-trash"
              square
              size="sm"
              @click="deleteToken(item)"
            />
          </div>
        </template>
      </UTable>
    </div>

    <!-- API Information -->
    <div class="surface-panel-soft space-y-4 rounded-xl border border-ink-100/90 p-5 sm:p-6">
      <div>
        <h3 class="text-lg font-medium text-ink-900">מידע API</h3>
        <p class="text-sm text-ink-500 mt-1">
          הסבר על שימוש ב-API Access Tokens עם ה-API שלנו.
        </p>
      </div>

      <div class="rounded-lg border border-ink-200/90 bg-white/85 p-4">
        <div class="space-y-3">
          <div class="flex items-start gap-3">
            <UIcon name="i-heroicons-information-circle" class="w-5 h-5 text-brand-600 mt-0.5 flex-shrink-0" />
            <div>
              <h4 class="text-sm font-medium text-ink-900">תחילת העבודה</h4>
              <p class="text-sm text-ink-600 mt-1">
                יש להשתמש ב-API Access Token בכותרת Authorization: <code class="bg-ink-100 px-1 rounded text-xs">Bearer YOUR_TOKEN</code>
              </p>
            </div>
          </div>

          <div class="flex items-start gap-3">
            <UIcon name="i-heroicons-shield-check" class="w-5 h-5 text-green-500 mt-0.5 flex-shrink-0" />
            <div>
              <h4 class="text-sm font-medium text-ink-900">אבטחה</h4>
              <p class="text-sm text-ink-600 mt-1">
                שמרו על ה-API Access Tokens במקום מאובטח ואל תשתפו אותם בפומבי. החליפו אותם מדי פעם לשיפור האבטחה.
              </p>
            </div>
          </div>

          <div class="flex items-start gap-3">
            <UIcon name="i-heroicons-clock" class="w-5 h-5 text-yellow-500 mt-0.5 flex-shrink-0" />
            <div>
              <h4 class="text-sm font-medium text-ink-900">מגבלות קצב</h4>
              <p class="text-sm text-ink-600 mt-1">
                קריאות ל-API מוגבלות בקצב כדי לשמור על יציבות השירות. פנו לתמיכה אם נדרש נפח שימוש גבוה יותר.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Access Token Modal -->
    <UsersSettingsAccessTokenModal
      v-model="accessTokenModal"
      @close="accessTokenModal = false"
    />
  </div>
</template>

<script setup>
import AbilitiesBadges from '~/components/users/settings/access-tokens/AbilitiesBadges.vue'

const accessTokenModal = ref(false)
const alert = useAlert()

// Use TanStack Query instead of Pinia store
const { list, remove: removeToken } = useTokens()

// Fetch tokens
const { data: tokens, isLoading: loading } = list({})

// Delete token mutation
const deleteTokenMutation = removeToken()

// Column pinning state
const columnPinning = ref({
  left: [],
  right: ['actions']
})

// Table columns configuration
const tableColumns = [
  {
    id: 'name',
    accessorKey: 'name',
    header: 'שם',
    enableSorting: true
  },
  {
    id: 'abilities',
    accessorKey: 'abilities',
    header: 'הרשאות',
    enableSorting: false
  },
  {
    id: 'actions',
    header: '',
    enableSorting: false,
    enableHiding: false
  }
]

const deleteToken = (token) => {
  alert.confirm("האם למחוק את הטוקן הזה?", () => {
    deleteTokenMutation.mutateAsync(token.id).then(() => {
      alert.success("הטוקן נמחק בהצלחה.")
    }).catch(() => {
      alert.error("אירעה שגיאה במחיקת הטוקן.")
    })
  })
}
</script>
