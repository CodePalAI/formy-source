/**
 * The questions the request bar offers to start from. They come from the
 * workspace (its own forms, its own words); a workspace without any gets the
 * same generic four the API gives, which suit any library: nothing in them
 * names a customer.
 */
export const DEFAULT_EXAMPLES = [
  'באילו ניסוחים מופיע "מספר זהות"?',
  'אילו קובצי PDF אינם נגישים?',
  'אילו טפסים עודכנו לאחרונה?',
  'כמה טפסים יש בכל תיקייה?',
]

export const MAX_EXAMPLES = 4

/** `GET /examples` as a list of texts, at most four; the generic four when it says nothing usable. */
export function normalizeExamples(response) {
  const list = Array.isArray(response?.examples) ? response.examples : []
  const texts = list
    .map(entry => String((typeof entry === 'string' ? entry : entry?.text_he) ?? '').trim())
    .filter(Boolean)
  return texts.length ? [...new Set(texts)].slice(0, MAX_EXAMPLES) : [...DEFAULT_EXAMPLES]
}
