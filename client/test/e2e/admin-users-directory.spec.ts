import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import he from '../../i18n/lang/he.json' with { type: 'json' }

test.setTimeout(120_000)
test.use({ actionTimeout: 15_000, navigationTimeout: 60_000, reducedMotion: 'reduce' })

function localOrigin(value: string | undefined, name: string) {
  if (!value) throw new Error(`${name} must identify the assigned isolated stack`)
  const url = new URL(value)
  if (url.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(url.hostname)) {
    throw new Error(`${name} must be a loopback HTTP URL`)
  }
  return url.origin
}

const ui = localOrigin(process.env.PLAYWRIGHT_BASE_URL, 'PLAYWRIGHT_BASE_URL')
const api = localOrigin(process.env.PLAYWRIGHT_API_BASE_URL, 'PLAYWRIGHT_API_BASE_URL')
const copy = he.admin.backoffice.users
const marker = `directory-${randomUUID().replaceAll('-', '')}`
const reviewDirectory = fileURLToPath(new URL('../../../.impeccable/review/', import.meta.url))
let storageState: Awaited<ReturnType<BrowserContext['storageState']>>
let fixture: Array<{ id: number; email: string }>
let seedAttempted = false
let headers: Record<string, string>
const pageErrors = new Map<Page, string[]>()

function fixtures(operation: 'seed' | 'cleanup') {
  const output = execFileSync(process.env.PLAYWRIGHT_PHP_BIN || 'php', [
    '-r', String.raw`
      require 'vendor/autoload.php';
      $app = require 'bootstrap/app.php';
      $app->loadEnvironmentFrom('.env.codex');
      $app->make(\Illuminate\Contracts\Console\Kernel::class)->bootstrap();
      if (!app()->environment('codex')
        || config('app.url') !== getenv('PLAYWRIGHT_API_BASE_URL')
        || !str_starts_with(DB::connection()->getDatabaseName(), 'opnform_codex_')) {
        throw new RuntimeException('Only the assigned isolated database may contain these fixtures.');
      }
      \Illuminate\Database\Eloquent\Model::withoutEvents(function () {
        DB::transaction(function () {
          $marker = '${marker}';
          if ('${operation}' === 'cleanup') {
            $users = \App\Models\User::where('email', 'like', $marker . '-%@example.test')->get();
            \App\Models\Email\EmailMessage::whereIn('user_id', $users->modelKeys())
              ->where('to_email', 'like', $marker . '-%@example.test')->delete();
            foreach ($users as $user) {
              $workspaceIds = $user->workspaces()->pluck('workspaces.id');
              foreach (\App\Models\Forms\Form::withTrashed()->where('creator_id', $user->id)->get() as $form) {
                $form->submissions()->delete();
                $form->forceDelete();
              }
              $user->workspaces()->detach();
              \App\Models\Workspace::whereIn('id', $workspaceIds)->delete();
              $user->featureFlags()->delete();
              $user->twoFactorAuth()->delete();
              $user->delete();
            }
            echo 'cleaned';
            return;
          }
          $names = ['נועה לוי', 'דנה כהן', 'אור בן דוד', 'מאיה ישראלי', 'Amir Cohen', 'רוני אברהם', 'טל שפירא'];
          $accounts = [];
          for ($i = 0; $i < 35; $i++) {
            $user = \App\Models\User::factory()->create([
              'name' => $names[$i % count($names)],
              'email' => $marker . '-' . $i . '@example.test',
              'email_verified_at' => $i % 3 === 0 ? null : now()->subDays($i),
              'blocked_at' => $i % 11 === 10 ? now()->subDay() : null,
              'created_at' => now()->subDays($i)->subMinutes(5),
              'last_seen_at' => $i % 4 === 0 ? null : now()->subHours($i),
              'acquisition_channel' => $i % 2 === 0 ? 'paid' : 'organic',
            ]);
            if ($i < 2) {
              \App\Models\Email\EmailMessage::factory()->create([
                'uuid' => (string) \Illuminate\Support\Str::uuid(),
                'user_id' => $user->id,
                'to_email' => $user->email,
                'to_name' => $user->name,
                'subject' => 'Synthetic preview email ' . $i,
                'queued_at' => now(),
              ]);
            }
            if ($i % 5 === 0) {
              $user->createTwoFactorAuth();
              $user->enableTwoFactorAuth();
            }
            if ($i % 7 === 0) {
              $user->featureFlags()->create(['flag' => 'morning_integration', 'enabled' => true]);
            }
            if ($i < 8) {
              $workspace = \App\Models\Workspace::factory()->create(['name' => 'צוות בדיקה ' . ($i + 1)]);
              $workspace->users()->attach($user->id, ['role' => 'admin']);
              for ($j = 0; $j <= $i % 3; $j++) {
                $form = \App\Models\Forms\Form::factory()->createdBy($user)->forWorkspace($workspace)->create([
                  'title' => 'טופס פניות לבדיקה ' . ($j + 1),
                  'slug' => $marker . '-' . $i . '-' . $j,
                  'description' => null,
                  'properties' => [['id' => 'name', 'name' => 'שם מלא', 'type' => 'text']],
                ]);
                for ($k = 0; $k < $i % 4; $k++) {
                  $form->submissions()->create([
                    'public_id' => (string) \Illuminate\Support\Str::uuid(),
                    'data' => ['name' => 'Synthetic response'],
                    'status' => 'completed',
                  ]);
                }
              }
            }
            $accounts[] = ['id' => $user->id, 'email' => $user->email];
          }
          echo json_encode($accounts, JSON_THROW_ON_ERROR);
        });
      });
    `,
  ], {
    cwd: fileURLToPath(new URL('../../../api', import.meta.url)),
    encoding: 'utf8',
    timeout: 60_000,
    env: { ...process.env, APP_ENV: 'codex' },
  })
  if (operation === 'cleanup') {
    expect(output.trim()).toBe('cleaned')
    return []
  }
  const accounts = JSON.parse(output.trim())
  expect(accounts).toHaveLength(35)
  return accounts
}

async function isolate(context: BrowserContext) {
  await context.route('**/*', route => {
    const origin = new URL(route.request().url()).origin
    return [ui, api].includes(origin) ? route.continue() : route.abort('blockedbyclient')
  })
}

test.beforeAll(async ({ browser, request }) => {
  expect(process.env.PLAYWRIGHT_NO_WEB_SERVER).toBe('1')
  const login = await request.post(`${api}/login`, {
    data: { email: 'e2e@example.test', password: 'Abcd@1234', remember: false },
  })
  expect(login.ok()).toBeTruthy()
  headers = { Accept: 'application/json', Authorization: `Bearer ${(await login.json()).token}` }
  const summary = await request.get(`${api}/admin/users/summary`, { headers })
  expect(summary.ok(), 'The actual users-directory API must be running').toBeTruthy()
  seedAttempted = true
  fixture = fixtures('seed')
  const context = await browser.newContext({ baseURL: ui })
  await isolate(context)
  const page = await context.newPage()
  await page.addLocatorHandler(page.getByRole('button', { name: 'הכרחיות בלבד', exact: true }), locator => locator.click())
  await page.goto('/login')
  await page.locator('input[name="email"]').fill('e2e@example.test')
  await page.locator('input[name="password"]').fill('Abcd@1234')
  await page.locator('form button[type="submit"]').first().click()
  await expect(page).toHaveURL(/\/home(?:\?|$)/, { timeout: 60_000 })
  storageState = await context.storageState()
  await context.close()
})

test.beforeEach(async ({ context, page }) => {
  const errors: string[] = []
  pageErrors.set(page, errors)
  page.on('pageerror', error => errors.push(error.message))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await isolate(context)
  await context.addCookies(storageState.cookies)
  await context.addInitScript(origins => {
    for (const origin of origins) {
      if (origin.origin !== location.origin) continue
      for (const item of origin.localStorage) localStorage.setItem(item.name, item.value)
    }
  }, storageState.origins)
  await page.addLocatorHandler(page.getByRole('button', { name: 'הכרחיות בלבד', exact: true }), locator => locator.click())
  await page.addLocatorHandler(page.locator('.formy-tour-skip').first(), locator => locator.click())
})

test.afterEach(async ({ page }) => {
  expect(pageErrors.get(page) || []).toEqual([])
  pageErrors.delete(page)
})

test.afterAll(() => {
  if (seedAttempted) fixtures('cleanup')
})

async function openUsers(page: Page, query: Record<string, string> = { q: marker }) {
  await page.goto(`/admin/users?${new URLSearchParams(query)}`)
  await expect(page.getByTestId('users-search')).toBeVisible()
  await expect(page.getByTestId('users-snapshot-new_7d')).toBeVisible()
  await expect(page.locator('.backoffice-table tbody tr').first()).toBeVisible({ timeout: 60_000 })
}

async function choose(page: Page, testId: string, label: string) {
  await page.getByTestId(testId).click()
  await page.getByRole('option', { name: label, exact: true }).click()
}

async function chooseColumns(page: Page, label: string) {
  await page.getByTestId('backoffice-columns').click()
  await choose(page, 'users-column-preset', label)
  await page.keyboard.press('Escape')
}

async function expectHitTarget(page: Page, testId: string, index = 0) {
  const control = page.getByTestId(testId).nth(index)
  await control.scrollIntoViewIfNeeded()
  expect(await control.evaluate(element => {
    const bounds = element.getBoundingClientRect()
    const hit = document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
    return hit === element || element.contains(hit)
  }), `${testId} must not be covered by floating chrome or adjacent columns`).toBe(true)
  await control.click({ trial: true })
}

test('global cohorts replace prior scope, advanced filters intersect and attribution links update the same route', async ({ page, request }) => {
  await openUsers(page)
  const summary = await (await request.get(`${api}/admin/users/summary`, { headers })).json()
  expect(summary.total).toBeGreaterThanOrEqual(36)
  // 27 of the 35 seeded accounts never build a form, so the activation cohort
  // always overflows one page — the drill-down reconciles against the page.
  expect(summary.without_forms).toBeGreaterThanOrEqual(27)
  await expect(page.getByTestId('users-view-all')).toContainText(String(summary.total))
  await page.getByTestId('users-snapshot-without_forms').click()
  await expect(page.getByTestId('users-search')).toHaveValue('')
  await expect(page).toHaveURL(/usage=without_forms/)
  await expect(page.locator('.backoffice-table tbody tr')).toHaveCount(Math.min(summary.without_forms, 25))
  await page.getByTestId('users-view-all').click()
  await page.getByTestId('users-search').fill(marker)
  await expect(page).toHaveURL(new RegExp(`q=${marker}`))
  await page.getByTestId('users-advanced-toggle').click()
  await choose(page, 'users-filter-two_factor', copy.two_factor_enabled)
  await expect(page.locator('.backoffice-table tbody tr')).toHaveCount(7)
  await choose(page, 'users-filter-feature_flag', copy.flag_morning_integration)
  await expect(page.locator('.backoffice-table tbody tr')).toHaveCount(1)
  await page.getByTestId('users-filter-chip-feature_flag').click()
  await page.getByTestId('users-filter-chip-two_factor').click()
  await expect(page.locator('.backoffice-table tbody tr')).toHaveCount(25)
  const attribution = page.getByTestId('users-attribution-channel').first()
  const href = await attribution.getAttribute('href')
  await attribution.click()
  await expect(page).toHaveURL(`${ui}${href}`)
  await expect(page.getByTestId('users-search')).toHaveValue('')
  await expect(page.getByTestId('users-filter-chip-channel')).toBeVisible()
})

test('the fresh inspector keeps identity through navigation, keyboard tabs and close focus', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1050 })
  await openUsers(page)
  const trigger = page.getByTestId('users-open-user').first()
  const detailResponse = page.waitForResponse(response => response.url() === `${api}/admin/users/${fixture[0].id}`)
  await trigger.click()
  expect((await detailResponse).ok()).toBeTruthy()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText(fixture[0].email)
  await expect(page.getByTestId('user-detail-two-factor')).toHaveText(copy.two_factor_enabled)
  await expect(page.getByTestId('users-refresh-status')).toContainText(copy.refresh_held)
  const tableRead = await page.getByTestId('users-table-freshness').locator('time').getAttribute('datetime')
  const accountRead = await page.getByTestId('user-detail-freshness').locator('time').getAttribute('datetime')
  await expect(page.getByTestId('users-snapshot-freshness').locator('time')).toBeVisible()
  const refreshResponse = page.waitForResponse(response => response.url() === `${api}/admin/users/${fixture[0].id}`)
  await page.getByTestId('user-detail-refresh').click()
  expect((await refreshResponse).ok()).toBeTruthy()
  await expect(page.getByTestId('user-detail-freshness').locator('time')).not.toHaveAttribute('datetime', accountRead!)
  await expect(page.getByTestId('users-table-freshness').locator('time')).toHaveAttribute('datetime', tableRead!)
  await expect(page.getByTestId('user-detail-previous')).toBeDisabled()
  await page.getByTestId('user-detail-tab-overview').focus()
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByTestId('user-detail-tab-forms')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('user-forms-panel')).toContainText('טופס פניות לבדיקה')
  await page.getByTestId('user-detail-next').click()
  await expect(dialog).toContainText(fixture[1].email)
  await expect(page.getByTestId('user-detail-tab-forms')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('user-forms-panel')).toContainText('טופס פניות לבדיקה 2')
  await expect(page.getByTestId('user-detail-previous')).toBeEnabled()
  await page.getByTestId('user-detail-tab-acquisition').click()
  await page.getByTestId('user-detail-previous').click()
  await expect(dialog).toContainText(fixture[0].email)
  await expect(page.getByTestId('user-detail-tab-acquisition')).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(trigger).toBeFocused()
})

test('email preview renders the counted message and keeps histories separate during navigation', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1050 })
  await openUsers(page)
  await page.getByTestId('users-open-user').first().click()
  const dialog = page.getByRole('dialog')
  await expect(page.getByTestId('user-detail-tab-overview')).toBeVisible()
  await page.getByTestId('user-detail-next').click()
  await expect(dialog).toContainText(fixture[1].email)
  await expect(page.getByTestId('user-detail-tab-overview')).toBeVisible()
  await page.getByTestId('user-detail-previous').click()
  await expect(dialog).toContainText(fixture[0].email)
  await page.getByTestId('user-detail-tab-email').click()

  const panel = page.getByTestId('user-email-panel')
  await expect(page.getByTestId('user-detail-tab-email').getByText('1', { exact: true })).toBeVisible()
  await expect(panel.getByRole('link', { name: 'Synthetic preview email 0' })).toHaveAttribute(
    'href', new RegExp(`/admin/emails\\?user_id=${fixture[0].id}&message=`),
  )
  await expect(panel).toContainText(he.admin.backoffice.emails.status_sent)

  let releaseEmails: () => void = () => {}
  const nextEmails = new Promise<void>(resolve => { releaseEmails = resolve })
  await page.route(`${api}/admin/emails?*`, async route => {
    if (new URL(route.request().url()).searchParams.get('user_id') === String(fixture[1].id)) {
      await nextEmails
    }
    await route.continue()
  })
  try {
    await page.getByTestId('user-detail-next').click()
    await expect(dialog).toContainText(fixture[1].email)
    await expect(page.getByTestId('user-detail-tab-email')).toHaveAttribute('aria-selected', 'true')
    await expect(panel.getByRole('link', { name: 'Synthetic preview email 0' })).toHaveCount(0)
  } finally {
    releaseEmails()
  }
  await expect(panel.getByRole('link', { name: 'Synthetic preview email 1' })).toBeVisible()
  await page.getByTestId('user-detail-next').click()
  await expect(dialog).toContainText(fixture[2].email)
  await expect(panel).toContainText(copy.email_empty)
  await expect(panel.getByRole('link', { name: /Synthetic preview email/ })).toHaveCount(0)
})

test('desktop inspector dismisses outside without breaking inside clicks, user switching or focus', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1050 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await openUsers(page)
  const trigger = page.getByTestId('users-open-user').first()
  const dialog = page.getByRole('dialog')
  await trigger.click()
  await page.getByTestId('user-detail-freshness').click()
  await expect(dialog).toBeVisible()

  await page.getByText(copy.description, { exact: true }).click()
  await expect(dialog).toBeHidden()

  await trigger.click()
  await page.getByTestId('users-search').click()
  await expect(dialog).toBeHidden()
  await expect(page.getByTestId('users-search')).toBeFocused()

  await trigger.click()
  await page.getByTestId('users-open-user').nth(1).click()
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText(fixture[1].email)
  await expect(page.getByTestId('user-detail-tab-overview')).toBeVisible()
  await expect(dialog).not.toContainText(fixture[0].email)

  await page.getByTestId('user-detail-close').click()
  await expect(dialog).toBeHidden()
  await expect(page.getByTestId('users-open-user').nth(1)).toBeFocused()
  await trigger.click()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(trigger).toBeFocused()

  await trigger.click()
  await page.getByTestId('user-detail-send-email').click()
  await expect(page.getByTestId('user-email-modal')).toBeVisible()
  await expect(page.getByTestId('user-detail-close')).toHaveCount(0)
  await expect(dialog).toContainText(fixture[0].email)
  await expect.poll(() => dialog.evaluate(element => element.contains(document.activeElement))).toBe(true)
})

test('mobile preview preserves email rendering, focus trapping and explicit dismissal', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openUsers(page)
  const trigger = page.getByTestId('users-open-user').first()
  const dialog = page.getByRole('dialog')
  await trigger.click()
  await page.getByTestId('user-detail-tab-email').click()
  await expect(page.getByTestId('user-email-panel').getByRole('link', { name: 'Synthetic preview email 0' })).toBeVisible()
  const bounds = await dialog.boundingBox()
  expect(bounds!.x).toBeGreaterThanOrEqual(-1)
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(391)
  await page.getByTestId('user-detail-close').focus()
  await page.keyboard.press('Shift+Tab')
  await expect.poll(() => dialog.evaluate(element => element.contains(document.activeElement))).toBe(true)
  await page.getByTestId('user-detail-close').click()
  await expect(dialog).toBeHidden()
  await expect(trigger).toBeFocused()
  await trigger.click()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(trigger).toBeFocused()
})

test('security columns persist and selection retains named off-page accounts', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await openUsers(page)
  await chooseColumns(page, copy.view_security)
  await expect(page.locator('th').filter({ hasText: copy.col_two_factor })).toBeVisible()
  await page.reload()
  await page.getByTestId('backoffice-columns').click()
  await expect(page.getByTestId('users-column-preset')).toContainText(copy.view_security)
  await page.keyboard.press('Escape')
  await page.getByTestId('users-select-row').first().click()
  await expect(page.getByTestId('users-selection-bar')).toBeVisible()
  await page.getByRole('button', { name: he.admin.backoffice.list.pagination_next, exact: true }).click()
  await expect(page.getByTestId('users-selection-off-page')).toBeVisible()
  await expect(page.getByTestId('users-select-row')).toHaveCount(10)
  await page.getByTestId('users-bulk-copy').click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(fixture[0].email)
  await page.getByTestId('users-review-selection').click()
  const target = page.getByTestId(`users-review-target-${fixture[0].id}`)
  await expect(target).toContainText(fixture[0].email)
  await expect(target).toContainText(`#${fixture[0].id}`)
  await expect(target).toContainText(copy.inspector_outside_results)
  await page.getByTestId(`users-review-remove-${fixture[0].id}`).click()
  await expect(page.getByTestId('users-review-confirm')).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('users-selection-bar')).toBeHidden()
  await page.getByTestId('users-select-row').first().click()
  await page.getByTestId('users-selection-clear').click()
  await expect(page.getByTestId('users-selection-bar')).toBeHidden()
})

test('verification names its confirmed target, records a partial failure and retries only that account', async ({ page }) => {
  await openUsers(page, { q: marker, status: 'unverified' })
  let rejectOnce = true
  const attempted: number[] = []
  await page.route(/\/admin\/users\/\d+\/email-verification$/, async route => {
    const id = Number(new URL(route.request().url()).pathname.split('/')[3])
    attempted.push(id)
    if (id === fixture[3].id && rejectOnce) {
      rejectOnce = false
      return route.fulfill({ status: 503, json: { message: 'Synthetic transient failure. Retry this account.' } })
    }
    return route.continue()
  })
  await page.getByTestId('users-select-row').nth(0).click()
  await page.getByTestId('users-select-row').nth(1).click()
  await page.getByTestId('users-bulk-verify').click()
  expect(attempted).toEqual([])
  await expect(page.getByTestId(`users-review-target-${fixture[0].id}`)).toContainText(fixture[0].email)
  await expect(page.getByTestId(`users-review-target-${fixture[3].id}`)).toContainText(fixture[3].email)
  await page.getByTestId('users-review-confirm').click()
  await expect(page.getByTestId('users-bulk-result')).toContainText(fixture[3].email)
  await expect(page.getByTestId('users-bulk-result')).toContainText('Synthetic transient failure.')
  expect(attempted).toEqual([fixture[0].id, fixture[3].id])
  await page.getByTestId('users-bulk-retry').click()
  await expect(page.getByTestId(`users-review-target-${fixture[0].id}`)).toHaveCount(0)
  await expect(page.getByTestId(`users-review-target-${fixture[3].id}`)).toContainText(fixture[3].email)
  await page.getByTestId('users-review-confirm').click()
  await expect(page.getByTestId('users-bulk-retry')).toBeHidden()
  expect(attempted).toEqual([fixture[0].id, fixture[3].id, fixture[3].id])
})

test('failed account reads disable actions and empty results stay recoverable', async ({ page }) => {
  await openUsers(page)
  await page.route(`${api}/admin/users/${fixture[6].id}`, route =>
    route.fulfill({ status: 404, json: { message: 'Synthetic missing account' } }))
  await page.getByTestId('users-open-user').nth(6).click()
  await expect(page.getByTestId('user-detail-error')).toBeVisible()
  await expect(page.getByTestId('user-detail-verify')).toBeDisabled()
  await expect(page.getByTestId('user-detail-send-email')).toBeDisabled()
  await page.getByTestId('user-detail-close').click()
  await page.getByTestId('users-search').fill(`missing-${marker}`)
  await expect(page.getByTestId('backoffice-empty')).toBeVisible()
  await page.getByTestId('backoffice-empty').getByRole('button').click()
  await expect(page.locator('.backoffice-table tbody tr').first()).toBeVisible()
})

test('mobile inspector traps focus and all controls stay within the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openUsers(page)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  const table = page.locator('.backoffice-table table')
  expect((await table.boundingBox())!.width).toBeLessThanOrEqual(340)
  const secondRow = await page.locator('.backoffice-table tbody tr').nth(1).boundingBox()
  expect(secondRow!.y + secondRow!.height, 'Two complete actionable rows must fit before the fold').toBeLessThanOrEqual(844)
  await expect(page.locator('#support-launcher')).toHaveCount(0)
  await expect(page.locator('#admin-actions button')).toHaveCount(0)
  for (const control of ['users-select-row', 'users-open-detail', 'users-row-menu']) {
    const bounds = await page.getByTestId(control).first().boundingBox()
    expect(bounds!.x).toBeGreaterThanOrEqual(0)
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390)
    await expectHitTarget(page, control)
    await expectHitTarget(page, control, 10)
  }
  await page.getByTestId('users-advanced-toggle').click()
  await expect(page.getByTestId('users-filter-role')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.getByTestId('users-advanced-toggle').click()
  await page.getByTestId('users-open-user').first().click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true)
  await expect.poll(() => dialog.evaluate(element => getComputedStyle(element).animationName)).toBe('none')
  await page.keyboard.press('Shift+Tab')
  expect(await dialog.evaluate(element => element.contains(document.activeElement))).toBe(true)
  const bounds = await dialog.boundingBox()
  expect(bounds!.x).toBeGreaterThanOrEqual(-1)
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(391)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})

test('mobile column choices render, scroll safely and retain shell support without floating controls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openUsers(page)
  const forms = page.locator('th').filter({ hasText: copy.col_forms })
  await expect(forms).toHaveCount(0)
  await page.getByTestId('backoffice-columns').click()
  await page.getByRole('checkbox', { name: copy.col_forms, exact: true }).check()
  await page.getByRole('checkbox', { name: copy.col_last_seen, exact: true }).check()
  await page.keyboard.press('Escape')
  await expect(forms).toBeVisible()
  await expect(page.locator('th').filter({ hasText: copy.col_last_seen })).toBeVisible()
  await page.reload()
  await expect(forms).toBeVisible()
  await chooseColumns(page, copy.view_security)
  await expect(page.locator('th').filter({ hasText: copy.col_two_factor })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  for (const control of ['users-select-row', 'users-open-detail', 'users-row-menu']) {
    await expectHitTarget(page, control)
  }
  await page.locator('.backoffice-table table').evaluate(table => {
    let parent = table.parentElement
    while (parent && parent.scrollWidth <= parent.clientWidth) parent = parent.parentElement
    if (!parent) throw new Error('Explicit columns must have a contained horizontal scroller')
    parent.scrollLeft = -parent.scrollWidth
  })
  for (const control of ['users-select-row', 'users-open-detail', 'users-row-menu']) {
    await expectHitTarget(page, control)
  }
  await page.getByTestId('users-console-tools').click()
  await expect(page.getByRole('button', { name: 'ללא הגבלה', exact: true })).toBeVisible()
  await page.getByTestId('users-console-support').click()
  await expect(page.getByTestId('support-form')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('#support-launcher')).toHaveCount(0)
  await page.getByRole('button', { name: he.admin.backoffice.palette.open, exact: true }).click()
  await page.keyboard.press('Escape')
})

test('@review captures the completed synthetic directory and inspector at desktop and mobile widths', async ({ page }) => {
  test.skip(process.env.FORMY_USERS_CAPTURE !== '1', 'Run the deliberate batched visual review only after functional checks.')
  await mkdir(reviewDirectory, { recursive: true })
  const metrics = []
  for (const [name, width, height] of [['desktop', 1440, 1050], ['mobile', 390, 844]] as const) {
    await page.setViewportSize({ width, height })
    await openUsers(page, { per_page: '10' })
    await page.evaluate(() => document.fonts.ready)
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({ path: `${reviewDirectory}${name}.png`, fullPage: true, animations: 'disabled' })
    metrics.push(await page.evaluate(viewport => ({
      viewport,
      documentWidth: document.documentElement.scrollWidth,
      firstRowY: document.querySelector('.backoffice-table tbody tr')?.getBoundingClientRect().y,
      secondRowBottom: document.querySelectorAll('.backoffice-table tbody tr')[1]?.getBoundingClientRect().bottom,
      fontFamily: getComputedStyle(document.querySelector('.users-console')!).fontFamily,
    }), width))
    metrics.push({ surface: name, contrast: await contrastFindings(page) })
    await page.getByTestId('users-open-user').first().click()
    await expect(page.getByTestId('user-detail-two-factor')).toBeVisible()
    await expect(page.getByTestId('user-detail-loading')).toBeHidden()
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({ path: `${reviewDirectory}inspector-${name}.png`, animations: 'disabled' })
    metrics.push({ surface: `inspector-${name}`, contrast: await contrastFindings(page, '[role="dialog"]') })
    await page.keyboard.press('Escape')
    await page.getByTestId('users-select-all').click()
    await page.getByRole('button', { name: he.admin.backoffice.list.pagination_next, exact: true }).click()
    await expect(page.getByTestId('users-selection-off-page')).toBeVisible()
    await page.getByTestId('users-review-selection').click()
    await expect(page.getByTestId('users-verification-review')).toBeVisible()
    await page.screenshot({ path: `${reviewDirectory}verification-${name}.png`, animations: 'disabled' })
    metrics.push({ surface: `verification-${name}`, contrast: await contrastFindings(page, '[role="dialog"]') })
    await page.keyboard.press('Escape')
    await page.getByTestId('users-selection-clear').click()
  }
  await writeFile(`${reviewDirectory}users-layout.json`, JSON.stringify({ data: 'Synthetic local fixtures only', ui, metrics }, null, 2))
})

async function contrastFindings(page: Page, root = '.users-console') {
  return page.locator(root).evaluate(element => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const context = canvas.getContext('2d', { willReadFrequently: true })!
    const rgba = (value: string) => {
      context.clearRect(0, 0, 1, 1)
      context.fillStyle = value
      context.fillRect(0, 0, 1, 1)
      return [...context.getImageData(0, 0, 1, 1).data].map((value, index) => index === 3 ? value / 255 : value)
    }
    const blend = (front: number[], back: number[]) =>
      [0, 1, 2].map(index => front[index] * front[3] + back[index] * (1 - front[3])).concat(1)
    const luminance = (color: number[]) => color.slice(0, 3).map(value => {
      const channel = value / 255
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
    }).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0)
    const findings = []
    for (const node of element.querySelectorAll<HTMLElement>('*')) {
      const text = [...node.childNodes].filter(child => child.nodeType === Node.TEXT_NODE).map(child => child.textContent).join('').trim()
      const bounds = node.getBoundingClientRect()
      if (!text || bounds.width < 3 || bounds.height < 3 || node.closest('[aria-hidden="true"], [disabled], [aria-disabled="true"]')) continue
      const style = getComputedStyle(node)
      if (style.visibility === 'hidden' || style.opacity === '0' || style.display === 'none') continue
      const layers = []
      for (let parent: HTMLElement | null = node; parent; parent = parent.parentElement) layers.push(rgba(getComputedStyle(parent).backgroundColor))
      const background = layers.reverse().reduce((color, layer) => blend(layer, color), [255, 255, 255, 1])
      const foreground = blend(rgba(style.color), background)
      const [dark, light] = [luminance(foreground), luminance(background)].sort((a, b) => a - b)
      const ratio = (light + 0.05) / (dark + 0.05)
      const size = parseFloat(style.fontSize)
      const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700)
      if (ratio < (large ? 3 : 4.5)) findings.push({
        text: text.slice(0, 70), ratio: Number(ratio.toFixed(2)), color: style.color,
        class: node.className,
      })
    }
    return findings
  })
}
