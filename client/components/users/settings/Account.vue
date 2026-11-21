<template>
  <div class="space-y-8">
    <!-- Profile Information Section -->
    <div class="surface-panel-soft space-y-4 rounded-xl border border-ink-100/90 p-5 sm:p-6">
      <div>
        <h3 class="text-lg font-medium text-ink-900">פרטי פרופיל</h3>
        <p class="text-sm text-ink-500 mt-1">
          עדכנו את פרטי הפרופיל שלכם וכתובת האימייל.
        </p>
      </div>

      <VForm>
        <form
          @submit.prevent="updateProfile"
        >
          <div class="max-w-sm">
            <text-input
              :form="profileForm"
              name="name"
              :ui="settingsInputUi"
              label="שם מלא"
              placeholder="הזן את שמך המלא"
              :required="true"
            />
            <text-input
              :form="profileForm"
              name="email"
              :ui="settingsInputUi"
              label="כתובת אימייל"
              native-type="email"
              placeholder="הזן את כתובת האימייל שלך"
              autocomplete="email"
              inputmode="email"
              autocapitalize="none"
              :spellcheck="false"
              dir="ltr"
              :required="true"
              :disabled="!canChangeEmail"
            >
              <template
                v-if="!canChangeEmail"
                #help
              >
                החשבון הזה מתחבר דרך Google, ולכן אין לו סיסמה. כדי לשנות את כתובת המייל צריך קודם להגדיר סיסמה לחשבון.
              </template>
            </text-input>

            <NuxtLink
              v-if="!canChangeEmail"
              :to="{ name: 'password-email' }"
              class="-mt-2 mb-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-brand-700 hover:text-brand-800"
            >
              <UIcon
                name="i-heroicons-key"
                class="h-4 w-4"
                aria-hidden="true"
              />
              הגדרת סיסמה לחשבון
            </NuxtLink>
          </div>

          <div
            aria-live="polite"
            role="region"
            aria-label="אישור שינוי כתובת המייל"
          >
            <div
              v-if="requiresPasswordConfirmation"
              class="mt-2 max-w-sm rounded-xl border border-amber-200 bg-amber-50/70 p-4"
            >
              <p class="mb-3 text-sm leading-6 text-amber-900">
                אתם משנים את כתובת המייל של החשבון. כדי לוודא שזה באמת אתם, הזינו את הסיסמה הנוכחית שלכם.
              </p>
              <text-input
                :form="profileForm"
                name="current_password"
                :ui="settingsInputUi"
                label="הסיסמה הנוכחית"
                native-type="password"
                placeholder="הזינו את הסיסמה הנוכחית"
                autocomplete="current-password"
                dir="ltr"
                :required="true"
              />
              <p class="text-xs leading-5 text-amber-800">
                נשלח קישור אימות לכתובת החדשה. עד שתאשרו אותו, החשבון יסומן כלא מאומת.
              </p>
            </div>
          </div>

          <div class="mt-4">
            <UButton
              type="submit"
              class="min-h-11 w-full justify-center sm:w-auto"
              :loading="profileForm.busy"
              color="primary"
            >
              שמירת שינויים
            </UButton>
          </div>
        </form>
      </VForm>
    </div>

    <UsersSettingsAccountPhone />

    <div class="rounded-xl border border-red-200/90 bg-red-50/70 p-5 sm:p-6">
      <div class="flex flex-col gap-2 items-start">
        <div>
          <h4 class="font-medium text-red-800">מחיקת חשבון</h4>
          <p class="mt-1 text-sm text-red-700/80">
            פעולה זו תמחק לצמיתות את החשבון כולו. לא ניתן לבטל אותה.
          </p>
        </div>
        
          <UButton
            color="error"
            class="min-h-11"
            :loading="deleteMutation.isPending.value"
            @click="confirmDeleteAccount"
          >
            מחיקת חשבון
          </UButton>
        
      </div>
    </div>
  </div>
</template>

<script setup>
import { readableServerMessage } from '~/lib/server-message.js'
// Use useAuth composable for all user-related mutations
const alert = useAlert()

// Auth composable (TanStack Query powered)
const {
  updateProfile: updateProfileMutationFactory,
  deleteAccount: deleteAccountFactory,
  invalidateUser
} = useAuth()

// Query mutations
const updateMutation = updateProfileMutationFactory()
const deleteMutation = deleteAccountFactory()

const { data: user } = useAuth().user()

// Profile form
// 16px is the threshold below which iOS Safari zooms the page on focus, and
// 44px is the smallest thing a thumb hits reliably. Settings is not a dense
// data grid; there is no reason for it to be smaller than either.
const settingsInputUi = {
  slots: {
    input: 'min-h-11 text-base',
  },
}

const profileForm = useForm({
  name: '',
  email: '',
  current_password: '',
})

// Google accounts were created without a password, so there is nothing to
// re-authenticate against. They are pointed at the reset flow instead of being
// left staring at a field they cannot fill in.
const canChangeEmail = computed(() => user.value?.can_change_email !== false)

const isEmailChanged = computed(() => {
  if (!user.value) return false
  return profileForm.email.trim().toLowerCase() !== String(user.value.email || '').toLowerCase()
})

const requiresPasswordConfirmation = computed(() => isEmailChanged.value && canChangeEmail.value)

// Update profile
const updateProfile = () => {
  // The mutation updates the user cache before its promise resolves.
  const emailChanged = isEmailChanged.value
  profileForm.mutate(updateMutation)
    .then(() => {
      invalidateUser()
      alert.success(emailChanged
        ? 'הפרטים עודכנו. שלחנו קישור אימות לכתובת החדשה.'
        : 'הפרטים שלכם עודכנו!')
    })
    .catch((error) => {
      console.error(error)
      alert.error(readableServerMessage(error) || 'עדכון הפרופיל נכשל.')
    })
    .finally(() => {
      // Never leave a password sitting in a form the user may walk away from.
      profileForm.current_password = ''
    })
}

// Delete account confirmation
const confirmDeleteAccount = () => {
  alert.confirm(
    'האם למחוק את החשבון שלכם?',
    deleteAccount
  )
}

// Delete account
const deleteAccount = () => {
  deleteMutation.mutateAsync()
    .then((data) => {
      alert.success(data?.message || 'החשבון שלכם נמחק.')
      // Navigation handled by deleteAccount mutation
    })
    .catch((error) => {
      alert.error(readableServerMessage(error) || 'מחיקת החשבון נכשלה.')
    })
}

// Copied field by field rather than over every form key: `current_password` is
// not part of the user record, and blindly mirroring keys would overwrite what
// the user just typed with `undefined` on every refetch.
function syncProfileForm(currentUser) {
  profileForm.name = currentUser.name ?? ''
  profileForm.email = currentUser.email ?? ''
  profileForm.current_password = ''
}

onBeforeMount(() => {
  if (user.value) syncProfileForm(user.value)
})

watch([
  () => user.value?.id,
  () => user.value?.name,
  () => user.value?.email,
  canChangeEmail,
], () => {
  if (user.value) syncProfileForm(user.value)
}, { immediate: true })

// Typing the old address back means the confirmation block disappears; the
// password must not survive it, visible or not.
watch(isEmailChanged, (changed) => {
  if (!changed) profileForm.current_password = ''
})

</script> 