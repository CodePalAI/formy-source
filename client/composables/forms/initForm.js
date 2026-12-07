import clonedeep from '~/lib/cloneDeep'
import { isReadonly } from 'vue'
import { generateUUID } from "~/lib/utils.js"
import { isRepeater, REPEATER_CONTRACT_VERSION } from "~/lib/forms/repeater.js"
import { normalizeRepeaterProperty } from "~/lib/forms/repeater-authoring.js"
import { withSigningDefaults } from "~/lib/forms/signingDefaults.js"
export const DEFAULT_COLOR = '#3B82F6'

export const initForm = (defaultValue = {}, withDefaultProperties = false) => {
  return useForm({
    title: "טופס יצירת קשר",
    visibility: "public",
    workspace_id: null,
    properties: withDefaultProperties ? getDefaultProperties() : [],
    repeater_contract_version: REPEATER_CONTRACT_VERSION,

    // Customization
    presentation_style: 'classic',
    language: 'he',
    font_family: null,
    theme: "default",
    width: "centered",
    layout_rtl: true,
    dark_mode: "light",
    color: DEFAULT_COLOR,
    no_branding: false,
    uppercase_labels: false,
    transparent_background: false,
    closes_at: null,
    closed_text:
      "הטופס הזה נסגר על ידי בעלי הטופס ואינו מקבל יותר תגובות.",
    auto_save: true,
    save_for_later: true,
    auto_focus: true,
    border_radius: 'small',
    size: 'md',
    text_size: 'md',
    show_progress_bar: true,

    // Submission
    submit_button_text: null,
    re_fillable: false,
    re_fill_button_text: null,
    submitted_text:
      "מעולה, התגובה שלכם נשמרה. תודה שהקדשתם מזמנכם.",
    use_captcha: false,
    captcha_provider: 'recaptcha',
    max_submissions_count: null,
    max_submissions_reached_text:
      "הטופס הזה הגיע למספר התגובות המרבי ולכן נסגר.",
    // Null on both halves means "keep responses forever", which stays the
    // default for every form unless the owner opts into a retention window.
    submission_retention_value: null,
    submission_retention_unit: null,
    // `standard` means "the settings on the other tabs apply as written".
    // Anything else masks a documented set of them; see
    // api/app/Service/Privacy/FormPrivacyPolicy.php.
    privacy_preset: 'standard',
    privacy_retention_justification: null,
    privacy_retention_owner: null,
    editable_submissions_button_text: "עריכת תגובה",
    confetti_on_submission: false,
    success_template: 'success',
    success_cta_text: null,
    success_cta_url: null,

    // Security & Privacy
    can_be_indexed: true,

    // Custom SEO
    seo_meta: {},

    // Settings for various features
    settings: {},
    analytics: {
      provider: null,
      tracking_id: null,
    },

    ...withSigningDefaults(defaultValue),
  })
}

export function getDefaultProperties() {
  return [
    {
      type: "nf-text",
      content: "<h1>טופס יצירת קשר</h1><p>מלאו את הטופס כדי ליצור איתנו קשר.</p>",
      name: "כותרת",
      id: generateUUID(),
    },
    {
      name: "שם מלא",
      type: "text",
      hidden: false,
      required: true,
      placeholder: "הזינו את השם המלא",
      id: generateUUID(),
    },
    {
      name: "אימייל",
      type: "email",
      hidden: false,
      // A contact request with no way to reply to it is a dead end for the owner.
      required: true,
      placeholder: "הזינו כתובת אימייל",
      id: generateUUID(),
    },
    {
      name: "הודעה",
      type: "text",
      hidden: false,
      multi_lines: true,
      placeholder: "כתבו כאן את ההודעה",
      id: generateUUID(),
    },
  ]
}

/**
 * Sets default values for form properties if they are not already defined.
 * This function ensures that all necessary form fields have a valid initial value,
 * which helps maintain consistency and prevents errors due to undefined properties.
 *
 * @param {Object} formData - The initial form data object
 * @returns {Object} A new object with default values applied where necessary
 */
export function setFormDefaults(formData) {
  const defaultValues = {
    title: 'טופס ללא כותרת',
    visibility: 'public',
    // Required by the API on every create, as initForm() sets them. A form that
    // reached the editor without them was refused with a 422 naming settings
    // its author never saw (FORMY-PHP-4Z).
    language: 'he',
    presentation_style: 'classic',
    theme: 'default',
    width: 'centered',
    size: 'md',
    text_size: 'md',
    border_radius: 'small',
    // Align with initForm() and the `forms.dark_mode` column default. A new
    // form is light unless its owner says otherwise: 'auto' handed the
    // decision to whatever OS the respondent happened to be on, which meant a
    // creator on a dark desktop opened the editor to a dark form they never
    // asked for and could not tell apart from a setting they had chosen. The
    // 'auto' option is still offered in Customization for owners who do want
    // it, and forms already saved with it keep it.
    dark_mode: 'light',
    color: '#3B82F6',
    uppercase_labels: false,
    no_branding: false,
    transparent_background: false,
    submit_button_text: null,
    confetti_on_submission: false,
    success_template: 'success',
    show_progress_bar: true,
    can_be_indexed: true,
    use_captcha: false,
    captcha_provider: 'recaptcha',
    properties: [],
  }

  const filledFormData = withSigningDefaults(clonedeep(formData))
  filledFormData.repeater_contract_version = REPEATER_CONTRACT_VERSION

  for (const [key, value] of Object.entries(defaultValues)) {
    if (filledFormData[key] === undefined || filledFormData[key] === null || (typeof value === 'string' && filledFormData[key] === '')) {
      filledFormData[key] = value
    }
  }

  // Handle required nested properties
  if (filledFormData.properties && Array.isArray(filledFormData.properties)) {
    filledFormData.properties = filledFormData.properties.map((property) => {
      const named = {
        ...property,
        name: property.name === '' || property.name === null || property.name === undefined ? 'שדה ללא שם' : property.name,
      }

      // A repeatable group carries a second layer of definitions the server
      // validates strictly: it refuses a child field with a setting a group
      // cannot support, and a total that names a field nobody can see. Those
      // settings arrive by duplicating a top-level field into a group or from
      // an AI-generated definition, so an owner who never opened the setting
      // would get a rejected save naming a key they have not heard of.
      return isRepeater(named) ? { ...named, ...normalizeRepeaterProperty(named) } : named
    })
  }

  // Ensure settings object exists and is a plain object (not a readonly proxy)
  ensureSettingsObject(filledFormData)

  return filledFormData
}

/**
 * Ensures the settings object exists and is a writable plain object.
 * This is crucial for reactive forms where settings might be undefined or a readonly proxy.
 *
 * @param {Object} formData - The form data object
 */
export function ensureSettingsObject(formData) {
  if (!formData) return

  const s = formData.settings
  if (!s || typeof s !== 'object' || Array.isArray(s)) {
    formData.settings = {}
  } else if (Object.isFrozen(s) || !Object.isExtensible(s) || isReadonly(s)) {
    // If settings is readonly/frozen, create a new writable copy
    formData.settings = { ...s }
  }
}
