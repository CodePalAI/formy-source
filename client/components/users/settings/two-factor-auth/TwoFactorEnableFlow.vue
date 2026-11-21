<template>
  <div class="two-factor-setup">
    <ol class="space-y-7">
      <li>
        <div class="flex items-start gap-3 sm:gap-4">
          <span
            class="mt-px flex size-7 shrink-0 items-center justify-center rounded-full border border-ink-200 text-sm font-semibold tabular-nums text-ink-700"
            aria-hidden="true"
          >1</span>
          <div class="min-w-0 flex-1">
            <h4
              ref="titleRef"
              tabindex="-1"
              class="two-factor-setup__title text-base font-semibold text-ink-900"
            >
              סרקו את הקוד באפליקציית האימות
            </h4>
            <p class="mt-1 text-sm leading-6 text-ink-500">
              באפליקציה (למשל Google&nbsp;Authenticator או Microsoft&nbsp;Authenticator) בחרו בהוספת חשבון וסרקו את הקוד.
            </p>
          </div>
        </div>

        <!-- Phones get the full width; from sm the body lines up under the heading. -->
        <div class="sm:ps-11">
          <div class="mt-4 flex flex-col gap-5 sm:flex-row sm:items-start sm:gap-6">
            <div class="flex shrink-0 flex-col gap-3 self-start">
              <!-- White in every theme: scanners read dark modules on a light field. -->
              <div
                class="rounded-xl border border-ink-100 bg-white p-2 shadow-xs admin-dark:border-transparent"
                role="img"
                aria-label="קוד QR להוספת Formy לאפליקציית האימות"
                data-testid="two-factor-qr"
              >
                <div
                  class="size-40 [&_svg]:block [&_svg]:size-full"
                  aria-hidden="true"
                  v-html="qrCode"
                />
              </div>
              <UButton
                v-if="uri"
                :to="uri"
                external
                color="neutral"
                variant="outline"
                icon="i-heroicons-device-phone-mobile"
                class="min-h-11 justify-center sm:hidden"
              >
                פתיחה באפליקציית האימות
              </UButton>
            </div>

            <div class="min-w-0 flex-1 space-y-4 text-sm">
              <dl class="space-y-4">
                <div v-if="account.issuer">
                  <dt class="text-ink-500">
                    שם הרשומה באפליקציה
                  </dt>
                  <dd class="mt-1 font-medium text-ink-900">
                    <bdi>{{ account.issuer }}</bdi>
                    <template v-if="account.name">
                      <span
                        class="mx-1.5 text-ink-300"
                        aria-hidden="true"
                      >·</span>
                      <bdi dir="ltr">{{ account.name }}</bdi>
                    </template>
                  </dd>
                </div>

                <div>
                  <dt class="text-ink-500">
                    לא מצליחים לסרוק? הזינו את המפתח ידנית
                  </dt>
                  <dd class="mt-1.5">
                    <div class="flex items-start gap-1">
                      <code
                        dir="ltr"
                        class="min-w-0 break-words py-2 font-mono text-[0.9375rem] leading-6 tracking-wide text-ink-900"
                        data-testid="two-factor-setup-key"
                      >{{ groupedSecret }}</code>
                      <UButton
                        color="neutral"
                        variant="ghost"
                        :icon="copied ? 'i-heroicons-check' : 'i-heroicons-document-duplicate'"
                        :aria-label="copied ? 'מפתח ההגדרה הועתק' : 'העתקת מפתח ההגדרה'"
                        class="size-11 shrink-0 justify-center"
                        data-testid="two-factor-copy-key"
                        @click="copySecret"
                      />
                    </div>
                    <p class="mt-1 text-ink-500">
                      בהזנה ידנית בחרו בסוג מפתח מבוסס זמן.
                    </p>
                    <span
                      class="sr-only"
                      aria-live="polite"
                    >{{ copied ? 'מפתח ההגדרה הועתק' : '' }}</span>
                  </dd>
                </div>
              </dl>
              <p class="leading-6 text-ink-500">
                הגדרתם בעבר? מחקו מהאפליקציה את רשומת Formy הישנה. הקוד שלה כבר לא יעבוד.
              </p>
            </div>
          </div>
        </div>
      </li>

      <li>
        <form
          class="min-w-0"
          novalidate
          @submit.prevent="submit"
        >
          <div class="flex items-start gap-3 sm:gap-4">
            <span
              class="mt-px flex size-7 shrink-0 items-center justify-center rounded-full border border-ink-200 text-sm font-semibold tabular-nums text-ink-700"
              aria-hidden="true"
            >2</span>
            <div class="min-w-0 flex-1">
              <label
                for="two-factor-setup-code"
                class="block text-base font-semibold text-ink-900"
              >
                הזינו את הקוד מהאפליקציה
              </label>
              <p
                id="two-factor-setup-code-hint"
                class="mt-1 text-sm leading-6 text-ink-500"
              >
                הקוד בן 6 ספרות ומתחלף כל 30 שניות.
              </p>
            </div>
          </div>

          <div class="sm:ps-11">
            <OtpCodeInput
              id="two-factor-setup-code"
              ref="codeInputRef"
              v-model="code"
              class="mt-4"
              name="two_factor_setup_code"
              :invalid="!!error"
              :disabled="confirming"
              clipboard-autofill
              :describedby="error ? 'two-factor-setup-code-hint two-factor-setup-code-error' : 'two-factor-setup-code-hint'"
              @complete="submit"
            />

            <p
              v-if="error"
              id="two-factor-setup-code-error"
              role="alert"
              class="mt-3 flex max-w-md items-start gap-1.5 text-sm leading-6 text-red-700 admin-dark:text-red-300"
              data-testid="two-factor-setup-error"
            >
              <UIcon
                name="i-heroicons-exclamation-circle"
                class="mt-1 size-4 shrink-0"
                aria-hidden="true"
              />
              <span>{{ error }}</span>
            </p>

            <div class="mt-5 flex flex-col gap-2 sm:flex-row sm:items-center">
              <UButton
                type="submit"
                color="primary"
                :loading="confirming"
                :disabled="!codeComplete"
                class="min-h-11 justify-center"
                data-testid="two-factor-confirm"
              >
                אישור והפעלה
              </UButton>
              <UButton
                type="button"
                color="neutral"
                variant="ghost"
                :disabled="confirming"
                class="min-h-11 justify-center"
                data-testid="two-factor-cancel-setup"
                @click="emit('cancel')"
              >
                ביטול
              </UButton>
            </div>
          </div>
        </form>
      </li>
    </ol>
  </div>
</template>

<script setup>
import { useClipboard } from '@vueuse/core'
import { isCompleteOtpCode } from '~/lib/otp-code.js'

const props = defineProps({
  confirming: { type: Boolean, default: false },
  secret: { type: String, required: true },
  qrCode: { type: String, required: true },
  uri: { type: String, default: null },
  error: { type: String, default: null },
})

const emit = defineEmits(['confirm', 'cancel', 'edit'])

const titleRef = ref(null)
const codeInputRef = ref(null)
const code = ref('')
const codeComplete = computed(() => isCompleteOtpCode(code.value))

const { copy, copied } = useClipboard({ copiedDuring: 2000, legacy: true })

const groupedSecret = computed(() => (props.secret.match(/.{1,4}/g) || []).join(' '))

// otpauth://totp/Formy%3Aname%40example.com?issuer=Formy&...
const account = computed(() => {
  const match = /^otpauth:\/\/totp\/([^?]+)/i.exec(props.uri || '')
  if (!match) return { issuer: 'Formy', name: null }
  let label = match[1]
  try {
    label = decodeURIComponent(label)
  } catch {
    return { issuer: 'Formy', name: null }
  }
  const separator = label.indexOf(':')
  return separator === -1
    ? { issuer: label, name: null }
    : { issuer: label.slice(0, separator), name: label.slice(separator + 1) }
})

const copySecret = () => {
  copy(props.secret)
}

const submit = () => {
  if (props.confirming || !codeComplete.value) return
  emit('confirm', code.value)
}

watch(code, (value) => {
  if (props.error && value) emit('edit')
})

// A rejected code is spent; clear it so the next attempt starts from the
// code the app shows now.
watch(() => props.error, (error) => {
  if (!error) return
  code.value = ''
  nextTick(() => codeInputRef.value?.focus({ preventScroll: true }))
})

onMounted(() => {
  nextTick(() => titleRef.value?.focus({ preventScroll: true }))
})
</script>

<style scoped>
.two-factor-setup__title:focus-visible {
  outline: none;
  box-shadow: none;
}
</style>
