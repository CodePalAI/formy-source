import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, type PropType } from 'vue'
import { enableAutoUnmount, renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead, renderSSRHead } from '@unhead/vue/server'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import TeamCollaborationPage from '../../pages/features/team-collaboration.vue'
enableAutoUnmount(afterEach)

mockNuxtImport('useCurrentActor', () => () => ({
  isAuthenticated: computed(() => false),
  isLocalActorMode: computed(() => false),
}))
mockNuxtImport('useFeatureFlag', () => () => false)
mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appUrl: 'https://formy.co.il', appName: 'Formy', seo: { defaultLocale: 'he_IL' } },
}))
mockNuxtImport('useRoute', () => () => ({ path: '/features/team-collaboration' }))
mockNuxtImport('useHead', async () => (await import('@unhead/vue')).useHead)
mockNuxtImport('useSeoMeta', async () => (await import('@unhead/vue')).useSeoMeta)
vi.mock('~/composables/useSubdomainRedirect', () => ({
  useSubdomainRedirect: () => ({ shouldRedirect: () => false }),
}))

type LinkTarget = string | { name?: string, path?: string, query?: Record<string, string> }

const LinkStub = defineComponent({
  name: 'NuxtLink',
  props: { to: { type: [String, Object] as PropType<LinkTarget>, default: '' } },
  setup: (props, { slots }) => () => {
    const target = props.to
    const path = typeof target === 'string' ? target : target.path || `/${target.name || ''}`
    return h('a', { href: path }, slots.default?.())
  },
})

async function renderPage() {
  const head = createHead()
  const html = await renderToString(TeamCollaborationPage, {
    global: { stubs: { NuxtLink: LinkStub, UIcon: true }, plugins: [head] },
  })
  const { headTags } = await renderSSRHead(head)
  const metadata = new DOMParser().parseFromString(`<html><head>${headTags}</head><body></body></html>`, 'text/html')
  return {
    body: new DOMParser().parseFromString(html, 'text/html'),
    schemas: [...metadata.querySelectorAll('script[type="application/ld+json"]')].map(script => JSON.parse(script.textContent || '{}')),
  }
}

const source = (path: string) => readFileSync(resolve(process.cwd(), '..', path), 'utf8')
const userModel = source('api/app/Models/User.php')
const inviteModel = source('api/app/Models/UserInvite.php')
const workspaceUsers = source('api/app/Http/Controllers/WorkspaceUserController.php')
const workspacePolicy = source('api/app/Policies/WorkspacePolicy.php')
const formPolicy = source('api/app/Policies/FormPolicy.php')
const submissionPolicy = source('api/app/Policies/FormSubmissionPolicy.php')
const submissionController = source('api/app/Http/Controllers/Forms/FormSubmissionController.php')
const workspaceController = source('api/app/Http/Controllers/WorkspaceController.php')
const morningPartner = source('api/app/Http/Controllers/Morning/MorningPartnerController.php')
const formController = source('api/app/Http/Controllers/Forms/FormController.php')
const trashController = source('api/app/Http/Controllers/Forms/TrashedFormsController.php')
const folderController = source('api/app/Http/Controllers/Forms/FolderController.php')
const integrationRegistry: Record<string, { duplication?: string }> = JSON.parse(source('client/data/forms/integrations.json'))
const dashboardLabels = JSON.parse(source('client/i18n/lang/he.json')).dashboard
const roleLabels: Record<string, string> = JSON.parse(source('client/i18n/lang/he.json')).workspaces.invite_user.roles
const text = (node: Element | Document | null | undefined) => (node?.textContent || '').replace(/\s+/g, ' ').trim()
const methodBody = (php: string, name: string) => {
  const start = php.indexOf(`function ${name}(`)
  expect(start, name).toBeGreaterThan(-1)
  const next = php.indexOf('function ', start + name.length + 10)
  return php.slice(start, next === -1 ? undefined : next)
}

const serverRoles = () => {
  const list = userModel.match(/const ROLES = \[([^\]]+)\]/)?.[1] || ''
  return [...list.matchAll(/self::(ROLE_[A-Z]+)/g)].map(([, constant]) => (
    userModel.match(new RegExp(`const ${constant} = '([a-z]+)'`))?.[1]
  ))
}

describe('team collaboration feature page public claim contract', () => {
  it('names exactly the workspace roles the server defines, with the app labels', async () => {
    const { body } = await renderPage()
    const labels = serverRoles().map(role => roleLabels[role!])
    expect(labels).toEqual(['מנהל', 'חבר', 'קריאה בלבד'])
    expect([...body.querySelectorAll('#roles dt')].map(text)).toEqual(labels)
    expect([...body.querySelectorAll('#permissions thead th')].map(text)).toEqual(['פעולה', ...labels])
  })

  it('grants each role only what the policies grant', async () => {
    const { body } = await renderPage()
    const matrix = Object.fromEntries([...body.querySelectorAll('#permissions tbody tr')].map(row => [
      text(row.querySelector('th')),
      [...row.querySelectorAll('td')].map(cell => text(cell)),
    ]))
    const viewOnly = ['צפייה בטפסים ובתגובות של הסביבה', 'ייצוא תגובות']
    const writers = ['יצירה, עריכה ומחיקה של טפסים', 'שכפול טופס, העברה לתיקייה או לסביבה אחרת ושחזור מהאשפה', 'עריכה ומחיקה של תגובות', 'חיבור אינטגרציות לטופס', 'שינוי השם והסמל של הסביבה']
    const adminOnly = ['הזמנה והסרה של חברים ושינוי תפקידים', 'שרת מייל, קוד מותאם אישית וחיבור Morning', 'מחיקת הסביבה']
    expect(Object.keys(matrix)).toEqual([...viewOnly, ...writers, ...adminOnly])
    for (const action of viewOnly) expect(matrix[action]).toEqual(['כן', 'כן', 'כן'])
    for (const action of writers) expect(matrix[action]).toEqual(['כן', 'כן', 'לא'])
    for (const action of adminOnly) expect(matrix[action]).toEqual(['כן', 'לא', 'לא'])

    expect(submissionController).toContain("$this->authorize('view', $form)")
    expect(formPolicy).toContain('return $user->ownsForm($form) && !$form->workspace->isReadonlyUser($user);')
    expect(submissionPolicy).toContain('$user->ownsForm($form) && !$form->workspace->isReadonlyUser($user)')
    expect(workspacePolicy).toContain("return $userWorkspace && $userWorkspace->role === 'admin';")
    expect(methodBody(workspacePolicy, 'inviteUser')).toContain('if (!$this->adminAction($user, $workspace))')
    expect(methodBody(workspacePolicy, 'update')).toMatch(/if \(\$workspace->isReadonlyUser\(\$user\)\) \{\s*return false;/)
    expect(methodBody(workspacePolicy, 'update')).not.toMatch(/adminAction|isAdminUser/)
    expect(methodBody(workspacePolicy, 'delete')).toContain('if (!$workspace->isAdminUser($user))')
    expect(methodBody(workspaceController, 'saveEmailSettings')).toContain("$this->authorize('adminAction', $request->workspace)")
    expect(methodBody(workspaceController, 'saveCustomCodeSettings')).toContain("$this->authorize('adminAction', $request->workspace)")
    expect(methodBody(morningPartner, 'store')).toContain('$this->assertAdmin($workspace)')
  })

  it('describes folders, duplicate, move and trash as the controllers implement them', async () => {
    const { body } = await renderPage()
    const organize = text(body.querySelector('#organize'))
    // Writers only: duplicate and move need update, the bulk move needs update per form, restore needs a writable member.
    expect(methodBody(formController, 'duplicate')).toContain("$this->authorize('update', $form)")
    expect(methodBody(formController, 'updateWorkspace')).toContain("$this->authorize('create', [Form::class, $workspace])")
    expect(methodBody(formController, 'bulk')).toContain("$this->authorize($action === 'trash' ? 'delete' : 'update', $form)")
    expect(methodBody(formPolicy, 'restore')).toContain('canPerformWriteOperation')
    // A copy has no responses and a new address; integrations follow the registry.
    expect(formController).toContain('$copy = $form->replicate();')
    const policy = (id: string) => integrationRegistry[id]?.duplication ?? 'copy'
    for (const id of ['email', 'slack', 'discord', 'telegram', 'webhook', 'make']) expect(policy(id), id).toBe('copy')
    for (const id of ['sms', 'morning']) expect(policy(id), id).toBe('inactive')
    for (const id of ['google_sheets', 'google_drive']) expect(policy(id), id).toBe('skip')
    expect(organize).toContain('SMS וחשבונית ירוקה מגיעים כבויים')
    expect(organize).toContain('את Google Sheets ו-Google Drive מחברים מחדש')
    // Folders belong to the workspace, and deleting one unfiles its forms.
    expect(methodBody(folderController, 'destroy')).toContain('Forms in this folder are unfiled')
    // The trash lists the forms the viewer created, and nothing purges it.
    expect(methodBody(trashController, 'index')).toContain("->where('creator_id', $actor->id)")
    expect(organize).toContain('בדף האשפה כל אחד רואה את הטפסים שהוא יצר')
    for (const label of [
      dashboardLabels.folders.label, dashboardLabels.folders.new, dashboardLabels.bulk.move,
      dashboardLabels.form_card.menu.duplicate, dashboardLabels.form_card.menu.switch_workspace,
      dashboardLabels.form_card.menu.trash, dashboardLabels.trash.title, dashboardLabels.trash.restore,
      dashboardLabels.trash.delete_forever, dashboardLabels.trash.restore_all, dashboardLabels.trash.empty_trash,
    ]) expect(organize, label).toContain(`״${label}״`)
  })

  it('states the invitation lifetime the server sets', async () => {
    const { body } = await renderPage()
    const days = [...`${inviteModel}\n${workspaceUsers}`.matchAll(/addDays\((\d+)\)/g)].map(([, value]) => Number(value))
    expect(days.length).toBeGreaterThanOrEqual(3)
    expect(new Set(days).size).toBe(1)
    expect(text(body.body)).toContain(`קישור שתקף ${days[0]} ימים`)
  })

  it('promises no role, routing, log or competitor claim the product lacks', async () => {
    const { body, schemas } = await renderPage()
    const published = `${text(body.body)} ${JSON.stringify(schemas)}`
    expect(published).not.toMatch(/בעל חשבון|מנהל סביבה|עורך טפסים|איש מכירות|נציג שירות|יוצר תוכן|שישה תפקידים/)
    expect(published).not.toMatch(/Audit Log|לוג ניהול|round-robin|ניתוב אוטומטי|הקצאת פניות|הערות פנימיות/)
    expect(published).not.toMatch(/השעיית גישה|מנתקת את כל המכשירים|להעביר את הבעלות|חיוב מאוחד|מותגיות נפרדת/)
    expect(published).not.toMatch(/Google Forms|Typeform|עומד בחוק הגנת הפרטיות|הזמנת מספר חברים/)
    expect(published).toContain('אין הרשאה לטופס בודד, אין הסתרת שדות לפי תפקיד ואין יומן שמראה מי צפה באילו תגובות')
  })

  it('keeps the in-page navigation and structured data in step with the page', async () => {
    const { body, schemas } = await renderPage()
    const anchors = [...body.querySelectorAll('nav[aria-label="ניווט פנים-עמוד"] a')]
    expect(anchors.length).toBeGreaterThan(0)
    for (const link of anchors) expect(body.querySelector(link.getAttribute('href')!)).not.toBeNull()

    const howTo = schemas.find(schema => schema['@type'] === 'HowTo')
    expect(howTo).not.toHaveProperty('totalTime')
    expect(howTo.step.map((step: { name: string }) => step.name)).toEqual([...body.querySelectorAll('#workflow h3')].map(text))

    const roles = schemas.find(schema => schema['@id']?.endsWith('#roles-list'))
    expect(roles.itemListElement.map((role: { name: string }) => role.name)).toEqual([...body.querySelectorAll('#roles dt')].map(text))

    const faq = schemas.find(schema => schema['@type'] === 'FAQPage')
    expect(faq.mainEntity.map((item: { name: string }) => item.name)).toEqual([...body.querySelectorAll('#faq summary')].map(text))
  })
})
