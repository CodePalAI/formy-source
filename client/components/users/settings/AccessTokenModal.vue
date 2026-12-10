<template>
  <UModal
    v-model:open="isOpen"
    @close="closeModal"
  >
    <template #header>
      <div class="flex items-center w-full gap-4 px-2">
        <h2 class="text-lg font-semibold text-ink-900">
          יצירת API Access Token
        </h2>
      </div>
      <UButton
        v-if="crisp.isEnabled"
        color="neutral"
        variant="soft"
        icon="i-heroicons-question-mark-circle"
        size="sm"
        @click="crisp.openHelpdesk()"
      >
        עזרה
      </UButton>
    </template>
 
    <template #body>
      <template v-if="token">
        <UAlert
          icon="i-heroicons-key-20-solid"
          color="success"
          variant="subtle"
          title="העתקת ה-API Access Token שלך"
          description="ה-API Access Token יוצג פעם אחת בלבד. ודאו לשמור אותו במקום בטוח."
        />
        <CopyContent
          class="mt-4"
          :content="token"
          label="העתקת ה-Token"
        />
      </template>

      <VForm v-else size="sm" class="surface-panel-soft rounded-xl border border-ink-100/90 p-4">
        <form
          @submit.prevent="createToken"
        >
          <div v-if="!token">
            <TextInput
              :form="tokenForm"
              name="name"
              :required="true"
              label="שם"
            />

            <FlatSelectInput
              :form="tokenForm"
              name="abilities"
              label="הרשאות"
              help="בחרו רק את ההרשאות שהחיבור באמת צריך. אפשר ליצור מספר טוקנים נפרדים לשימושים שונים."
              :options="abilitiesOptions"
              :ui="{ slots: { option: 'items-start py-2.5' } }"
              multiple
            >
              <template #option="{ option }">
                <div class="flex-grow text-start">
                  <p class="font-medium text-ink-900">
                    {{ option.name }}
                  </p>
                  <p
                    v-if="option.description"
                    class="mt-0.5 text-xs leading-relaxed text-ink-500"
                  >
                    {{ option.description }}
                  </p>
                </div>
              </template>
            </FlatSelectInput>

            <!-- A token keeps working after a password reset, so creating one
                 costs the password, as changing the email does. Accounts
                 created through Google have none to ask for. -->
            <TextInput
              v-if="requiresPassword"
              :form="tokenForm"
              name="current_password"
              native-type="password"
              autocomplete="current-password"
              dir="ltr"
              :required="true"
              label="הסיסמה הנוכחית"
              help="כדי לוודא שזה באמת אתם."
            />

            <!-- The 404-not-403 trap: an out-of-scope call answers "not found"
                 so a token cannot map the API by probing. Correct for security,
                 but it reads as a wrong address, so say it here rather than let
                 an owner hunt for a typo that does not exist. -->
            <p class="mt-3 text-xs leading-relaxed text-ink-500">
              חלק מהפעולות זמינות רק מתוך הממשק ולא דרך טוקן — למשל קריאת ההגשות של טופס,
              מחיקת טופס וניהול חברי צוות. פנייה אליהן עם טוקן תחזיר תשובת ״לא נמצא״,
              גם כשהכתובת נכונה.
            </p>
          </div>
        </form>
      </VForm>
    </template>

    <template #footer>
      <UButton
        color="neutral"
        variant="outline"
        @click="closeModal"
      >
        סגירה
      </UButton>
      <UButton
        v-if="!token"
        type="submit"
        :loading="tokenForm.busy"
        @click="createToken"
      >
        יצירת API Access Token
      </UButton>
    </template>
  </UModal>
</template>

<script setup>
import CopyContent from "~/components/open/forms/components/CopyContent.vue"
import { readableServerMessage } from '~/lib/server-message.js'

const props = defineProps({
  modelValue: {
    type: Boolean,
    default: false
  }
})

const emit = defineEmits(['close'])

const { assignableAbilities, create } = useTokens()
const alert = useAlert()
const { data: user } = useAuth().user()
const requiresPassword = computed(() => user.value?.can_change_email !== false)
// The header "עזרה" button calls crisp.openHelpdesk(); without this the template
// referenced an undefined `crisp` and threw on click. The button only renders
// when a Crisp workspace is configured (`crisp.isEnabled`).
const crisp = useCrisp()

const abilitiesOptions = computed(() => assignableAbilities.map(ability => ({
  name: ability.title,
  value: ability.name,
  description: ability.description
})))

const token = ref('')
const tokenForm = useForm({
  name: "",
  abilities: abilitiesOptions.value.map(ability => ability.value),
  current_password: "",
})

// Create token mutation
const createTokenMutation = create()

// Modal state
const isOpen = computed({
  get: () => props.modelValue,
  set: (value) => emit('close', value)
})

// Methods
const closeModal = () => {
  tokenForm.reset()
  token.value = ''
  isOpen.value = false
}

function createToken() {
  tokenForm.mutate(createTokenMutation).then((response) => {
    // Assuming the response contains the token
    token.value = response.token || response.data?.token || response
  }).catch((error) => {
    // A wrong password is shown under its own field.
    if (!tokenForm.errors.has('current_password')) {
      alert.error(readableServerMessage(error) || "אירעה שגיאה ביצירת הטוקן.")
    }
  }).finally(() => {
    // Never leave a password sitting in a form the user may walk away from.
    tokenForm.current_password = ''
  })
}
</script>
