import { hasKeptAnswers } from '~/lib/forms/typed-before-load.js'

/**
 * What a visitor sees when the page never started and the automatic reloads
 * are spent: the same message and the same "load again" the error page gives a
 * chunk that failed (error.vue), so the two failures read alike.
 *
 * The app is not running, so this cannot be a Vue component or use i18n. It is
 * plain DOM appended to <body>, outside #__nuxt, where hydration neither
 * touches it nor is touched by it, and the copy is a fixed copy of
 * `errors.chunk_failure_*` (kept equal to the locale files by a unit test).
 */
export const STALLED_PAGE_COPY = {
  he: {
    title: 'הדף לא נטען עד הסוף',
    body: 'חלק מהדף לא הצליח לרדת. בדרך כלל זו תקלת רשת רגעית, וטעינה מחדש פותרת אותה.',
    answersKept: 'מה שכבר הקלדתם נשמר בלשונית הזו ויחזור לטופס כשהוא ייטען.',
    retry: 'טעינה מחדש',
  },
  en: {
    title: 'This page did not finish loading',
    body: 'Part of the page failed to download. It is usually a connection hiccup and loading again fixes it.',
    answersKept: 'What you already typed is saved in this tab and will be back in the form once it loads.',
    retry: 'Load again',
  },
}

const NOTICE_ID = 'formy-stalled-page-notice'

function copyFor(lang) {
  return String(lang || '').toLowerCase().startsWith('en') ? STALLED_PAGE_COPY.en : STALLED_PAGE_COPY.he
}

/** An explicit tap is not a loop: clear the reload guards and start over, as error.vue does. */
export function reloadFromScratch() {
  try {
    window.sessionStorage?.removeItem('formy:chunk-recovery')
    window.sessionStorage?.removeItem('nuxt:reload')
  } catch {
    // Storage unavailable; the reload below still works.
  }
  window.location.reload()
}

function styled(element, styles) {
  Object.assign(element.style, styles)
  return element
}

export function showStalledPageNotice(doc = document) {
  if (!doc?.body || doc.getElementById(NOTICE_ID)) return null
  const root = doc.documentElement
  const lang = root?.getAttribute('lang') || 'he'
  const copy = copyFor(lang)

  const notice = styled(doc.createElement('section'), {
    position: 'fixed',
    insetInline: '16px',
    bottom: '16px',
    zIndex: '2147483000',
    maxWidth: '480px',
    marginInline: 'auto',
    padding: '20px',
    borderRadius: '12px',
    // DESIGN.md: stroke-soft, surface, ink and the body step.
    border: '1px solid #dbe5f1',
    background: '#ffffff',
    color: '#25252f',
    boxShadow: '0 10px 30px rgba(37, 37, 47, 0.18)',
    fontFamily: 'inherit',
    fontSize: '0.9375rem',
    lineHeight: '1.5',
    textAlign: 'start',
  })
  notice.id = NOTICE_ID
  notice.setAttribute('role', 'alert')
  notice.setAttribute('lang', copy === STALLED_PAGE_COPY.en ? 'en' : 'he')
  notice.setAttribute('dir', copy === STALLED_PAGE_COPY.en ? 'ltr' : 'rtl')
  notice.setAttribute('aria-labelledby', `${NOTICE_ID}-title`)

  const title = styled(doc.createElement('h2'), { margin: '0 0 6px', fontSize: '1.25rem', fontWeight: '600', color: '#15151c' })
  title.id = `${NOTICE_ID}-title`
  title.textContent = copy.title
  notice.append(title)

  const body = styled(doc.createElement('p'), { margin: '0', color: '#52526a' })
  body.textContent = copy.body
  notice.append(body)

  if (hasKeptAnswers()) {
    const kept = styled(doc.createElement('p'), { margin: '6px 0 0', fontWeight: '600' })
    kept.textContent = copy.answersKept
    notice.append(kept)
  }

  const retry = styled(doc.createElement('button'), {
    marginTop: '14px',
    minHeight: '48px',
    minWidth: '48px',
    padding: '10px 20px',
    border: '0',
    borderRadius: '8px',
    background: '#1e4fd0',
    color: '#ffffff',
    font: 'inherit',
    fontWeight: '600',
    cursor: 'pointer',
  })
  retry.type = 'button'
  retry.textContent = copy.retry
  retry.addEventListener('click', () => reloadFromScratch())
  notice.append(retry)

  doc.body.append(notice)
  return notice
}

/** The page started after all: the notice is wrong now. */
export function removeStalledPageNotice(doc = document) {
  doc?.getElementById?.(NOTICE_ID)?.remove()
}
