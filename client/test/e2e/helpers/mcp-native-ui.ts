import { expect, type Locator, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { currentTotp } from '../../../../scripts/mcp-live/support.mjs'
import { scopedSelection } from '../../../../scripts/mcp-consumer/oauth-flow.mjs'
import { requireOAuthProfile } from '../../../../scripts/mcp-consumer/oauth-profiles.mjs'
import { copyMcpAuthority, equalMcpAuthority, isMcpAuthorityReduction } from '../../../lib/mcp/authority.js'
import { readMcpConnection } from '../../../lib/mcp/contracts.js'
import { isMcpUuid } from '../../../lib/mcp/privacy.js'
import { assertNativeUi, type NativeApprovalHandle, type NativeUiObserver } from './mcp-native-observer.ts'

const he = JSON.parse(readFileSync(new URL('../../../i18n/lang/he.json', import.meta.url), 'utf8'))
const sleep = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds))
const exact = (value: string) => new RegExp(`^${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`)

export type NativeUiActor = {
    id: number
    email: string
    password: string
    workspace_id: number
    workspace_name: string
    form_id: number
    form_title: string
    totp: { secret: string; digits: number; seconds: number; algorithm: string }
}
export type NativeUiProfile = 'submission-export' | 'submission-export-cancel'
export type NativeBrowserNavigation = { authorizationUrl: URL; callbackOrigin: string; completionUrl: URL }
export type NativeUiPage = {
    forPage(page: Page): NativeUiPage
    navigateConsent(attempt: NativeBrowserNavigation): Promise<void>
    loginAtManagement(issuer: string): Promise<void>
    reviewConsent(): Promise<void>
    selectClosedAuthority(): Promise<void>
    decideConsent(decision: 'approve' | 'deny'): Promise<void>
    reviewOperation(url: URL): Promise<Readonly<{ handle: NativeApprovalHandle; witness: object }>>
    reviewRefusal(url: URL): Promise<ReturnType<NativeUiObserver['bindFailure']>>
    decideOperation(
        handle: NativeApprovalHandle,
        decision: 'approve' | 'deny',
        verification?: 'current' | 'incorrect-password',
    ): Promise<ReturnType<NativeUiObserver['decision']>>
    waitForRealDecisionDeadline(handle: NativeApprovalHandle): Promise<void>
    requireSameDocumentHalfLifeInvalidation(handle: NativeApprovalHandle, witness: object): Promise<void>
    manageObservedConnection(action: 'revoke' | 'reduce' | 'open', removeFields?: string[]): Promise<void>
    assertLayout(): Promise<void>
}

export function createNativeUi({
    page: initialPage,
    observer,
    actor,
    profile,
    fieldIds,
    interaction = 'pointer',
}: {
    page: Page
    observer: NativeUiObserver
    actor: NativeUiActor
    profile: NativeUiProfile
    fieldIds: string[]
    interaction?: 'pointer' | 'keyboard'
}) {
    assertNativeUi(profile === 'submission-export' || profile === 'submission-export-cancel')
    const selected = requireOAuthProfile(profile)
    const authority = scopedSelection(actor, fieldIds, profile)
    let origin: string | null = null
    let navigation: NativeBrowserNavigation | null = null
    observer.expectActor(actor.id)
    observer.expectOwnAvatar(actor.email)
    observer.expectAuthority(authority)
    observer.registerUiSecret('password', actor.password)
    observer.registerUiSecret('mfa-seed', actor.totp.secret)

    function pageView(page: Page): NativeUiPage {
        observer.registerPage(page)

        async function activate(locator: Locator, key = 'Enter') {
            if (interaction === 'pointer') {
                await locator.click()
                return
            }
            for (let step = 0; step < 120; step++) {
                if (
                    await locator.evaluate(
                        (element) => element === document.activeElement || element.contains(document.activeElement),
                    )
                ) {
                    await page.keyboard.press(key)
                    return
                }
                await page.keyboard.press('Tab')
            }
            throw new Error('MCP_NATIVE_KEYBOARD_TARGET_UNREACHABLE')
        }
        async function select(locator: Locator, checked: boolean) {
            if ((await locator.isChecked()) !== checked) {
                if (interaction === 'pointer') await locator.setChecked(checked)
                else await activate(locator, 'Space')
            }
            assertNativeUi((await locator.isChecked()) === checked)
        }
        async function freshTotp() {
            let code = currentTotp(actor.totp)
            if (observer.hasPrivateValue(code)) {
                assertNativeUi(actor.totp.seconds === 30)
                await sleep(30000 - (Date.now() % 30000) + 50)
                code = currentTotp(actor.totp)
                assertNativeUi(!observer.hasPrivateValue(code))
            }
            observer.registerUiSecret('totp', code)
            return code
        }
        async function grant(scope: Locator, value: string) {
            const identifier = scope.locator('bdi').filter({ hasText: exact(value) })
            const details = scope.locator('details').filter({ has: page.getByText(value, { exact: true }) })
            if (
                (await details.count()) &&
                !(await details.first().evaluate((element) => element instanceof HTMLDetailsElement && element.open))
            )
                await activate(details.first().locator('summary'))
            await select(identifier.locator('..').locator('..').getByRole('checkbox'), true)
        }
        async function clean() {
            await observer.drain()
            await observer.assertPrivateSurfacesClean(page)
        }

        function responseFor(path: string, method = 'POST') {
            return page.waitForResponse((response) => {
                const url = new URL(response.url())
                return url.origin === origin && url.pathname === path && response.request().method() === method
            })
        }
        async function login() {
            assertNativeUi(origin)
            await page.waitForURL((url) => url.origin === origin && url.pathname === '/login')
            await page.locator('input[name=email]').fill(actor.email)
            await page.locator('input[name=password]').fill(actor.password)
            await select(page.getByRole('checkbox', { name: he.auth.login.remember_me, exact: true }), false)
            const [passwordResponse] = await Promise.all([
                responseFor('/api/login'),
                activate(page.getByRole('button', { name: he.auth.login.submit, exact: true })),
            ])
            assertNativeUi(passwordResponse.status() === 422)
            const dialog = page.getByRole('dialog')
            await expect(dialog).toBeVisible()
            const code = await freshTotp()
            const [mfaResponse] = await Promise.all([
                responseFor('/api/auth/two-factor/verify'),
                dialog.locator('input[inputmode=numeric]').first().pressSequentially(code),
            ])
            assertNativeUi(mfaResponse.status() === 200)
            await expect(dialog).not.toBeVisible()
            await observer.drain()
            observer.nativeSessionWitness()
        }
        async function bindOperation(approvalUrl: URL) {
            assertNativeUi(origin && approvalUrl.origin === origin && !approvalUrl.search)
            const id = approvalUrl.pathname.match(/^\/settings\/mcp\/approvals\/([^/]+)$/)?.[1]
            assertNativeUi(id && isMcpUuid(id))
            observer.allowHandoff(approvalUrl.href)
            await page.goto(approvalUrl.href)
            await expect(page.getByRole('button', { name: he.mcp.approval.review, exact: true })).toBeVisible()
            await expect(page.locator('h1')).toBeFocused()
            const [response] = await Promise.all([
                responseFor(`/mcp/approvals/${id}/bind`),
                activate(page.getByRole('button', { name: he.mcp.approval.review, exact: true })),
            ])
            await observer.drain()
            return { id, status: response.status() }
        }

        return {
            forPage: pageView,
            async navigateConsent(attempt: NativeBrowserNavigation) {
                assertNativeUi(
                    page.url() === 'about:blank' && attempt.completionUrl.href === `${attempt.callbackOrigin}/complete`,
                )
                origin = attempt.authorizationUrl.origin
                navigation = attempt
                observer.expectAuthorization(attempt.authorizationUrl)
                await page.goto(attempt.authorizationUrl.href)
                await login()
                await expect(page.getByRole('button', { name: he.mcp.review_request, exact: true })).toBeVisible()
                await observer.drain()
                observer.nativeSessionWitness()
                await clean()
            },
            async loginAtManagement(issuer: string) {
                const url = new URL(issuer)
                assertNativeUi(
                    origin === null &&
                        page.url() === 'about:blank' &&
                        url.origin === issuer &&
                        url.protocol === 'https:' &&
                        url.hostname === 'localhost',
                )
                origin = issuer
                await page.goto(`${origin}/settings/mcp`)
                await login()
                await page.waitForURL((value) => value.origin === origin && value.pathname === '/settings/mcp')
                await expect(page.locator('[data-journey-private]')).toBeVisible()
                await clean()
            },
            async reviewConsent() {
                await activate(page.getByRole('button', { name: he.mcp.review_request, exact: true }))
                // The consent screen opens on its one-screen choice; this flow drives the full editor behind it.
                const advanced = page.getByTestId('mcp-consent-advanced-toggle')
                const editor = page.getByText(he.mcp.no_default_access, { exact: true })
                await expect(advanced.or(editor).first()).toBeVisible()
                if (await advanced.isVisible()) await activate(advanced)
                await expect(editor).toBeVisible()
                assertNativeUi((await page.getByRole('checkbox', { checked: true }).count()) === 0)
                await clean()
            },
            async selectClosedAuthority() {
                assertNativeUi(selected.accountGrants.length === 0)
                await select(page.getByRole('checkbox', { name: actor.workspace_name, exact: true }), true)
                const grants = page.getByRole('group', { name: he.mcp.workspace_grants, exact: true })
                await expect(grants).toHaveCount(1)
                for (const value of selected.workspaceGrants) await grant(grants, value)
                await select(page.getByRole('checkbox', { name: actor.form_title, exact: true }), true)
                await activate(page.getByRole('button', { name: he.mcp.choose_fields, exact: true }))
                for (const id of fieldIds) {
                    const identifier = page.locator('p > bdi').filter({ hasText: exact(id) })
                    await select(identifier.locator('..').locator('..').getByRole('checkbox'), true)
                }
                assertNativeUi(
                    (await page.getByRole('radio', { name: he.mcp.all_fields, exact: true }).isChecked()) === false,
                )
                await clean()
            },
            async decideConsent(decision: 'approve' | 'deny') {
                assertNativeUi(navigation)
                if (decision === 'approve') {
                    await activate(page.getByRole('button', { name: he.mcp.review_access, exact: true }))
                    const confirmation = page.getByRole('checkbox', { name: he.mcp.confirm_exact_access, exact: true })
                    assertNativeUi(!(await confirmation.isChecked()))
                    await select(confirmation, true)
                }
                await clean()
                await activate(
                    page.getByRole('button', {
                        name: decision === 'approve' ? he.mcp.approve_connection : he.mcp.deny,
                        exact: true,
                    }),
                )
                await page.waitForURL((url) => url.href === navigation?.completionUrl.href)
                await clean()
                assertNativeUi(observer.consentDecision(page).status === 200)
            },
            async reviewOperation(approvalUrl: URL) {
                const bound = await bindOperation(approvalUrl)
                assertNativeUi(bound.status === 200)
                await expect(page.locator('#mcp-preview-title')).toBeFocused()
                const handle = observer.approvalHandle(page, bound.id)
                const witness = observer.nativeSessionWitness()
                observer.assertBoundSession(handle, witness)
                assertNativeUi(observer.approval(handle).twoFactorRequired === true)
                assertNativeUi(
                    !(await page
                        .getByRole('checkbox', { name: he.mcp.approval.confirm_exact_operation, exact: true })
                        .isChecked()),
                )
                await clean()
                return Object.freeze({ handle, witness })
            },
            async reviewRefusal(approvalUrl: URL) {
                const bound = await bindOperation(approvalUrl)
                assertNativeUi(bound.status === 404)
                const failure = observer.bindFailure(page, bound.id)
                assertNativeUi(failure.code === 'not_found')
                await expect(page.getByRole('alert')).toBeFocused()
                await expect(page.locator('#mcp-preview-title')).toHaveCount(0)
                await expect(page.locator('input[name^="mcp-current-"]')).toHaveCount(0)
                await clean()
                return failure
            },
            async decideOperation(
                handle: NativeApprovalHandle,
                decision: 'approve' | 'deny',
                verification: 'current' | 'incorrect-password' = 'current',
            ) {
                observer.assertApprovalPage(handle, page)
                if (decision === 'approve') {
                    const password = verification === 'current' ? actor.password : `${actor.password}-incorrect`
                    observer.registerUiSecret('password', password)
                    await select(
                        page.getByRole('checkbox', { name: he.mcp.approval.confirm_exact_operation, exact: true }),
                        true,
                    )
                    await page.locator('input[name=mcp-current-password]').fill(password)
                    await page.locator('input[name=mcp-current-two-factor]').fill(await freshTotp())
                }
                const path = `/mcp/approvals/${observer.approval(handle).id}/decision`
                const response = responseFor(path)
                await Promise.all([
                    response,
                    activate(
                        page.getByRole('button', {
                            name: decision === 'approve' ? he.mcp.approval.approve : he.mcp.approval.deny,
                            exact: true,
                        }),
                    ),
                ])
                await observer.drain()
                for (const name of ['mcp-current-password', 'mcp-current-two-factor']) {
                    const input = page.locator(`input[name=${name}]`)
                    if (await input.count()) assertNativeUi((await input.inputValue()) === '')
                }
                await clean()
                const outcome = observer.decision(handle)
                if (outcome.status === 200) await expect(page.locator('#mcp-receipt-title')).toBeFocused()
                else {
                    assertNativeUi(outcome.code && typeof he.mcp.approval.errors[outcome.code] === 'string')
                    await expect(page.getByRole('alert')).toBeFocused()
                    await expect(
                        page.getByRole('alert').getByText(he.mcp.approval.errors[outcome.code], { exact: true }),
                    ).toBeVisible()
                }
                return outcome
            },
            async waitForRealDecisionDeadline(handle: NativeApprovalHandle) {
                observer.assertApprovalPage(handle, page)
                const deadline = observer.approval(handle).deadline
                const decisions = observer.counts().decisions
                const remaining = deadline - Date.now()
                assertNativeUi(remaining > 0 && remaining <= 300000)
                await sleep(remaining + 50)
                await expect(page.getByRole('alert')).toBeVisible()
                await expect(page.getByRole('alert')).toBeFocused()
                assertNativeUi(
                    (await page.getByRole('button', { name: he.mcp.approval.approve, exact: true }).count()) === 0 &&
                        observer.counts().decisions === decisions,
                )
                await clean()
            },
            async requireSameDocumentHalfLifeInvalidation(handle: NativeApprovalHandle, witness: object) {
                observer.assertApprovalPage(handle, page)
                observer.assertBoundSession(handle, witness)
                const timing = observer.sessionTiming(witness)
                assertNativeUi(timing.expiresAt - timing.issuedAt === 240000 && timing.halfLifeAt > Date.now())
                const documentTime = await page.evaluate(() => performance.timeOrigin)
                const decisions = observer.counts().decisions
                const background = await page.context().newPage()
                try {
                    await background.bringToFront()
                    assertNativeUi((await page.evaluate(() => document.visibilityState)) === 'hidden')
                    await sleep(Math.max(0, timing.halfLifeAt - Date.now()) + 50)
                    await page.bringToFront()
                    assertNativeUi((await page.evaluate(() => document.visibilityState)) === 'visible')
                    await expect
                        .poll(
                            async () => {
                                await observer.drain()
                                return observer.hasRefreshed(witness)
                            },
                            { timeout: 15000 },
                        )
                        .toBe(true)
                    await expect(page.getByRole('alert')).toBeVisible()
                    await expect(page.getByRole('alert')).toBeFocused()
                    await expect(
                        page.getByRole('alert').getByText(he.mcp.approval.errors.session_changed, { exact: true }),
                    ).toBeVisible()
                    assertNativeUi(
                        (await page.evaluate(() => performance.timeOrigin)) === documentTime &&
                            observer.counts().decisions === decisions,
                    )
                    await clean()
                } finally {
                    await background.close()
                }
            },
            async manageObservedConnection(action: 'revoke' | 'reduce' | 'open', removeFields: string[] = []) {
                assertNativeUi(origin)
                assertNativeUi(
                    action === 'reduce'
                        ? removeFields.length > 0 &&
                              new Set(removeFields).size === removeFields.length &&
                              removeFields.every((id) => fieldIds.includes(id))
                        : removeFields.length === 0,
                )
                await page.goto(`${origin}/settings/mcp`)
                const card = page
                    .locator('li')
                    .filter({ has: page.locator('bdi').filter({ hasText: exact(observer.connectionId()) }) })
                await expect(card).toHaveCount(1)
                const writes = observer.counts().management_writes
                await activate(card.locator('summary'))
                await observer.drain()
                assertNativeUi(observer.counts().management_writes === writes)
                if (action === 'revoke') {
                    await activate(card.getByRole('button', { name: he.mcp.disconnect, exact: true }))
                    const dialog = page.getByRole('dialog')
                    await expect(dialog).toBeVisible()
                    const [response] = await Promise.all([
                        responseFor(`/mcp/connections/${observer.connectionId()}`, 'DELETE'),
                        activate(dialog.getByRole('button', { name: he.mcp.confirm_disconnect, exact: true })),
                    ])
                    assertNativeUi(response.status() === 204)
                    await expect(dialog).not.toBeVisible()
                    await expect(card.getByText(he.mcp.status_revoked, { exact: true })).toBeVisible()
                } else if (action === 'reduce') {
                    const detailPath = `/mcp/connections/${observer.connectionId()}`
                    const detailResponse = page.waitForResponse((response) => {
                        const url = new URL(response.url())
                        return (
                            url.origin === origin &&
                            url.pathname === detailPath &&
                            response.request().method() === 'GET'
                        )
                    })
                    const [response] = await Promise.all([
                        detailResponse,
                        activate(card.getByRole('button', { name: he.mcp.reduce_access, exact: true })),
                    ])
                    assertNativeUi(response.status() === 200)
                    const detail = readMcpConnection(await response.json())
                    assertNativeUi(
                        detail.id === observer.connectionId() && equalMcpAuthority(detail.authority, authority),
                    )
                    const reduced = copyMcpAuthority(authority)
                    reduced.workspaces[0].forms[0].field_ids = fieldIds.filter((id) => !removeFields.includes(id))
                    assertNativeUi(
                        isMcpAuthorityReduction(reduced, detail.authority) &&
                            !equalMcpAuthority(reduced, detail.authority),
                    )
                    const dialog = page.getByRole('dialog')
                    await expect(dialog).toBeVisible()
                    await activate(dialog.getByRole('button', { name: he.mcp.choose_fields, exact: true }))
                    for (const id of removeFields) {
                        const identifier = dialog.locator('p > bdi').filter({ hasText: exact(id) })
                        await select(identifier.locator('..').locator('..').getByRole('checkbox'), false)
                    }
                    await activate(dialog.getByRole('button', { name: he.mcp.review_reduction, exact: true }))
                    const savedResponse = page.waitForResponse((value) => {
                        const url = new URL(value.url())
                        return (
                            url.origin === origin &&
                            url.pathname === `${detailPath}/grants` &&
                            value.request().method() === 'PUT'
                        )
                    })
                    const [saved] = await Promise.all([
                        savedResponse,
                        activate(dialog.getByRole('button', { name: he.mcp.save_reduction, exact: true })),
                    ])
                    const submitted = saved.request().postDataJSON()
                    assertNativeUi(
                        submitted &&
                            Object.keys(submitted).sort().join(',') === 'authority,consent_version' &&
                            submitted.consent_version === detail.consent_version &&
                            equalMcpAuthority(submitted.authority, reduced),
                    )
                    assertNativeUi(saved.status() === 200)
                    const changed = readMcpConnection(await saved.json())
                    assertNativeUi(
                        changed.id === detail.id &&
                            changed.consent_version === detail.consent_version + 1 &&
                            equalMcpAuthority(changed.authority, reduced),
                    )
                    await expect(dialog).not.toBeVisible()
                }
                await clean()
            },
            async assertLayout() {
                assertNativeUi((await page.locator('[data-journey-private]').getAttribute('dir')) === 'rtl')
                const geometry = await page.evaluate(() => ({
                    width: window.innerWidth,
                    overflow: document.documentElement.scrollWidth > window.innerWidth,
                    reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
                }))
                assertNativeUi(!geometry.overflow && geometry.reduced)
                for (const input of await page.locator('input[name^="mcp-current-"]').all()) {
                    const id = await input.getAttribute('id')
                    assertNativeUi(
                        id &&
                            (await page
                                .locator('label')
                                .evaluateAll(
                                    (labels, inputId) =>
                                        labels.some(
                                            (label) =>
                                                label instanceof HTMLLabelElement &&
                                                label.htmlFor === inputId &&
                                                !!label.textContent?.trim(),
                                        ),
                                    id,
                                )) &&
                            (await input.getAttribute('dir')) === 'ltr',
                    )
                }
                await clean()
            },
        }
    }
    return pageView(initialPage)
}
