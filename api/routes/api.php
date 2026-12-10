<?php

use App\Http\Controllers\Auth\ForgotPasswordController;
use App\Http\Controllers\Auth\LoginController;
use App\Http\Controllers\Auth\OAuthController;
use App\Http\Controllers\Auth\OidcLinkController;
use App\Http\Controllers\Auth\PageActivityController;
use App\Http\Controllers\Auth\PresenceController;
use App\Http\Controllers\Auth\RefreshTokenController;
use App\Http\Controllers\Auth\RegisterController;
use App\Http\Controllers\Auth\ResetPasswordController;
use App\Http\Controllers\Auth\UserController;
use App\Http\Controllers\Auth\VerificationController;
use App\Http\Controllers\Forms\FormController;
use App\Http\Controllers\Forms\FolderController;
use App\Http\Controllers\Forms\WorkspaceActivityController;
use App\Http\Controllers\Forms\FormStatsController;
use App\Http\Controllers\Forms\MvpDashboardFormController;
use App\Http\Controllers\Forms\FormSubmissionController;
use App\Http\Controllers\Forms\Integration\EmailFieldSubmissionCopyController;
use App\Http\Controllers\Forms\Integration\FormIntegrationsController;
use App\Http\Controllers\Morning\MorningIssuanceController;
use App\Http\Controllers\Morning\MorningPreviewController;
use App\Http\Controllers\Forms\Integration\FormIntegrationsEventController;
use App\Http\Controllers\Forms\Integration\FormZapierWebhookController;
use App\Http\Controllers\Forms\Integration\GoogleSheetsDestinationController;
use App\Http\Controllers\Messaging\MetaWebhookController;
use App\Http\Controllers\Forms\PastAnswerSuggestionController;
use App\Http\Controllers\Forms\PublicFormController;
use App\Http\Controllers\Morning\MorningConnectionController;
use App\Http\Controllers\Payments\PaymentConnectionController;
use App\Http\Controllers\Morning\MorningPartnerCallbackController;
use App\Http\Controllers\Morning\MorningPartnerController;
use App\Http\Controllers\CashCow\CashCowAppLinkController;
use App\Http\Controllers\CashCow\CashCowAppCatalogController;
use App\Http\Controllers\CashCow\CashCowAppActivityController;
use App\Http\Controllers\CashCow\CashCowAppAutomationController;
use App\Http\Controllers\CashCow\CashCowEventController;
use App\Http\Controllers\CashCow\CashCowAppFormsController;
use App\Http\Controllers\CashCow\CashCowAppPlacementController;
use App\Http\Controllers\CashCow\CashCowStorefrontController;
use App\Http\Controllers\CashCow\CashCowAppSessionController;
use App\Http\Controllers\CashCow\CashCowLinkApprovalController;
use App\Http\Controllers\CashCow\WorkspaceCashCowStoreController;
use App\Http\Middleware\CashCow\AuthenticateCashCowSession;
use App\Http\Controllers\Settings\OAuthProviderController;
use App\Http\Controllers\Settings\PasswordController;
use App\Http\Controllers\Settings\ProfileController;
use App\Http\Controllers\Settings\TokenController;
use App\Http\Controllers\SubscriptionController;
use App\Http\Controllers\Forms\TemplateController;
use App\Http\Controllers\Auth\UserInviteController;
use App\Http\Controllers\Forms\FormPaymentController;
use App\Http\Controllers\WorkspaceController;
use App\Http\Controllers\BulkSendController;
use App\Http\Controllers\ContactController;
use App\Http\Controllers\ContactGroupController;
use App\Http\Controllers\WorkspaceUserController;
use App\Service\Storage\SafeFileResponseService;
use Illuminate\Foundation\Http\Middleware\HandlePrecognitiveRequests;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use App\Http\Controllers\ClientAddressController;
use App\Http\Controllers\HealthCheckController;

/*
|--------------------------------------------------------------------------
| API Routes
|--------------------------------------------------------------------------
|
| Here is where you can register API routes for your application. These
| routes are loaded by the RouteServiceProvider within a group which
| is assigned the "api" middleware group. Enjoy building your API!
|
*/

if (config('app.self_hosted')) {
    Route::get('/healthcheck', [HealthCheckController::class, 'apiCheck']);
}

// What TrustProxies resolved for the caller, for the deploy smoke. No session,
// cookies or activity tracking: it must not change anything it measures.
Route::get('/client-address', ClientAddressController::class)->withoutMiddleware([
    \App\Http\Middleware\EncryptCookies::class,
    \Illuminate\Session\Middleware\StartSession::class,
    \App\Http\Middleware\ImpersonationMiddleware::class,
    \App\Http\Middleware\CheckUserIsBlocked::class,
    \App\Http\Middleware\TrackUserActivity::class,
])->name('client-address');

// Telemetry never consumes product quotas, updates presence, or enters impersonation logging.
Route::prefix('journey')->name('journey.')->withoutMiddleware([
    'throttle:formy.api',
    \App\Http\Middleware\EncryptCookies::class,
    \Illuminate\Session\Middleware\StartSession::class,
    \App\Http\Middleware\ImpersonationMiddleware::class,
    \App\Http\Middleware\CheckUserIsBlocked::class,
    \App\Http\Middleware\TrackUserActivity::class,
])->middleware(\App\Http\Middleware\JourneyBoundary::class)->group(function () {
    Route::post('contexts', [\App\Http\Controllers\Journey\JourneyController::class, 'context'])
        ->middleware('throttle:journey-contexts')->name('contexts');
    Route::post('events', [\App\Http\Controllers\Journey\JourneyController::class, 'events'])
        ->middleware('throttle:journey-events')->name('events');
    Route::post('replay-segments', [\App\Http\Controllers\Journey\JourneyController::class, 'replay'])
        ->middleware('throttle:journey-replay')->name('replay');
});

// Meta shares source IPs across tenants. Keep callbacks stateless and outside
// the browser API throttle; the controller enforces signatures and body limits.
Route::withoutMiddleware([
    'throttle:formy.api',
    \App\Http\Middleware\EncryptCookies::class,
    \Illuminate\Session\Middleware\StartSession::class,
    \App\Http\Middleware\ImpersonationMiddleware::class,
    \App\Http\Middleware\CheckUserIsBlocked::class,
    \App\Http\Middleware\TrackUserActivity::class,
])->group(function () {
    Route::get('/webhooks/meta/whatsapp', [MetaWebhookController::class, 'verify'])
        ->name('webhooks.meta.whatsapp.verify');
    Route::post('/webhooks/meta/whatsapp', [MetaWebhookController::class, 'receive'])
        ->name('webhooks.meta.whatsapp.receive');
});

// Morning delivers an approved connection here: the user's masked id, their
// email and a key it just created for their business, signed with Formy's
// partner code. Public and stateless like the Meta callbacks; the token in
// the path names one approval request and is single-use. The controller
// checks the signature over the raw body before reading anything, and never
// logs the body. See docs/morning-integration-runbook.md.
Route::withoutMiddleware([
    'throttle:formy.api',
    \App\Http\Middleware\EncryptCookies::class,
    \Illuminate\Session\Middleware\StartSession::class,
    \App\Http\Middleware\ImpersonationMiddleware::class,
    \App\Http\Middleware\CheckUserIsBlocked::class,
    \App\Http\Middleware\TrackUserActivity::class,
])->group(function () {
    Route::post('/morning/partner/callback/{token}', MorningPartnerCallbackController::class)
        ->where('token', '[A-Za-z0-9]{'.\App\Models\Morning\MorningPartnerConnectionAttempt::TOKEN_LENGTH.'}')
        ->middleware('throttle:formy.morning.partner.callback')
        ->name('morning.partner.callback');
});

// Cardcom calls this when something happens on a payment page. Cardcom does
// not sign it, so it is only a nudge: the attempt the secret in the path
// names is checked by asking Cardcom directly, the body is never trusted or
// stored, and every caller gets the same "OK" (CardcomWebhookController).
// Stateless like the callbacks above. See docs/cardcom-payments-runbook.md.
Route::withoutMiddleware([
    'throttle:formy.api',
    \App\Http\Middleware\EncryptCookies::class,
    \Illuminate\Session\Middleware\StartSession::class,
    \App\Http\Middleware\ImpersonationMiddleware::class,
    \App\Http\Middleware\CheckUserIsBlocked::class,
    \App\Http\Middleware\TrackUserActivity::class,
])->group(function () {
    Route::match(['get', 'post'], '/payments/webhooks/cardcom/{webhookToken}', \App\Http\Controllers\Payments\CardcomWebhookController::class)
        ->where('webhookToken', '[A-Za-z0-9_-]{1,128}')
        ->middleware('throttle:formy.payments.webhooks')
        ->name('payments.webhooks.cardcom');
});

Route::prefix('evidence')->name('evidence.')->middleware('throttle:formy.evidence.public')->group(function () {
    Route::get('copies/{token}', [\App\Http\Controllers\Evidence\EvidenceCopyController::class, 'show'])
        ->name('copies.show');
    Route::get('copies/{token}/package', [\App\Http\Controllers\Evidence\EvidenceCopyController::class, 'package'])
        ->name('copies.package');
    Route::get('copies/{token}/certificate', [\App\Http\Controllers\Evidence\EvidenceCopyController::class, 'certificate'])
        ->name('copies.certificate');
    Route::post('copies/{token}/email', [\App\Http\Controllers\Evidence\EvidenceCopyController::class, 'email'])
        ->name('copies.email');
    Route::get('trust-bundle', [\App\Http\Controllers\Evidence\EvidencePublicController::class, 'trustBundle'])
        ->name('trust-bundle');
    Route::get('roots/{date}', [\App\Http\Controllers\Evidence\EvidencePublicController::class, 'root'])
        ->name('roots.show');
    Route::get('service-status', [\App\Http\Controllers\Evidence\EvidencePublicController::class, 'serviceStatus'])
        ->name('service-status');
});

// Document Studio files on disks that cannot presign (local development,
// tests). The signature covers the path; production hands out S3 URLs.
Route::get('/studio-files', [\App\Http\Controllers\Studio\StudioFileController::class, 'show'])
    ->middleware('signed.public')
    ->name('studio.files.show');

// Employee-onboarding files on disks that cannot presign (local development,
// tests); the same arrangement as studio-files, under `employees/` only.
Route::get('/employee-files', [\App\Http\Controllers\Employees\EmployeeSignedFileController::class, 'show'])
    ->middleware('signed.public')
    ->name('employees.files.show');

// Proposal review files on disks that cannot presign (local development,
// tests); the same arrangement as studio-files, under `review/` only.
Route::get('/review-files', [\App\Http\Controllers\Review\ReviewFileController::class, 'show'])
    ->middleware('signed.public')
    ->name('review.files.show');

Route::group(['middleware' => 'auth.multi'], function () {
    Route::post('logout', [LoginController::class, 'logout'])->name('logout');
    // Sliding session: the client renews past half the token's lifetime so an
    // active user is never signed out on a fixed schedule.
    Route::post('auth/refresh', [RefreshTokenController::class, 'refresh'])->name('auth.refresh');
    Route::post('auth/oidc/link', [OidcLinkController::class, 'link'])->name('oidc.link');

    // Approving a CashCow store link from the popup the settings page opens.
    // The approving half needs a signed-in workspace admin; see
    // CashCowLinkApprovalController for the public half that names the store.
    Route::post('cashcow/link-requests/{state}/approve', [CashCowLinkApprovalController::class, 'approve'])
        ->where('state', '[A-Za-z0-9]{48}')
        ->middleware('throttle:formy.cashcow.link')
        ->name('cashcow.link-requests.approve');

    // Unsplash
    Route::get('/unsplash', [\App\Http\Controllers\Content\UnsplashController::class, 'index'])->name('unsplash.index');
    Route::post('/unsplash/download', [\App\Http\Controllers\Content\UnsplashController::class, 'download'])->name('unsplash.download');

    Route::get('user', [UserController::class, 'current'])->name('user.current')->middleware('resolve.actor');
    Route::delete('user', [UserController::class, 'deleteAccount']);

    // Verify-by-code, for the publish gate. Authenticated and address-less on
    // purpose: the address comes off the session user, so neither endpoint can
    // be aimed at somebody else's inbox. The public link flow below is
    // unchanged and remains the primary path.
    Route::post('email/verification-code', [VerificationController::class, 'requestCode'])
        ->name('verification.code.request');
    Route::post('email/verification-code/confirm', [VerificationController::class, 'confirmCode'])
        ->name('verification.code.confirm');
    // Guided tours — flips the matching `*_tour_completed_at` column so a tour
    // only auto-starts on the user's genuine first visit, on any device. The
    // key allowlist mirrors UserController::TOUR_COLUMNS.
    Route::post('user/tours/{tour}/complete', [UserController::class, 'completeTour'])
        ->whereIn('tour', ['dashboard', 'form-builder', 'submissions', 'bulk-send', 'contacts'])
        ->name('user.tours.complete')
        ->middleware('resolve.actor');

    // "How did you hear about us" — asked once on the dashboard rather than in
    // the register form, which is a conversion surface. Write-once; feeds the
    // backoffice `signup_source` column.
    Route::post('user/signup-source', [UserController::class, 'recordSignupSource'])
        ->name('user.signup-source')
        ->middleware('resolve.actor');

    // First greeting in the create-form wizard. Write-once and atomic, so the
    // "welcome + confetti" moment happens exactly once per account no matter
    // how many tabs or devices ask for it.
    Route::post('user/creation-welcome', [UserController::class, 'acknowledgeCreationWelcome'])
        ->name('user.creation-welcome')
        ->middleware('resolve.actor');

    // "הכול מוכר לי" on the review notice an OAuth account claim leaves
    // (FORMY-COPY-CLAIM B). Answers with the `GET /user` body.
    Route::post('user/claim-review', [UserController::class, 'acknowledgeClaimReview'])
        ->name('user.claim-review')
        ->middleware('resolve.actor');

    // The account's mobile number: the phone step an OAuth sign-up is held at
    // while one is required, and the account settings after that. Answers
    // with the `GET /user` body. Never on behalf of an impersonated account:
    // the notice under the field is the account holder's consent.
    Route::post('user/phone', [UserController::class, 'updatePhone'])
        ->name('user.phone')
        ->middleware(['resolve.actor', 'throttle:10,1,user-phone:']);

    // "Somebody is at the keyboard." Input-free and content-free: the only
    // thing recorded is the server's clock. Read by the recovery reminders so
    // they never interrupt a person who is mid-sentence in the editor.
    // Rate-limited well above the client's own once-a-minute cadence, which
    // leaves room for several tabs without leaving room for a loop.
    Route::post('user/presence', [PresenceController::class, 'store'])
        ->name('user.presence')
        ->middleware(['resolve.actor', 'throttle:20,1,presence:']);

    // The page heartbeat behind the admin console's "current page" and page
    // history. Carries a route pattern, never an address. Like the journey
    // telemetry it spends no product API budget and is not activity: it never
    // moves `last_seen_at`. Impersonated sessions are dropped in the controller.
    Route::post('user/page-activity', [PageActivityController::class, 'store'])
        ->name('user.page-activity')
        ->withoutMiddleware(['throttle:formy.api', \App\Http\Middleware\TrackUserActivity::class])
        ->middleware(['resolve.actor', 'throttle:60,1,page-activity:']);

    // The signature-form trial is opt-in: the owner starts it, or sets the
    // offer aside, from the share page, the sidebar, a quota banner or an
    // email link. See PlanTrialService and PlanTrialController.
    Route::prefix('plan-trial')->name('plan-trial.')->middleware(['resolve.actor', 'throttle:20,1,plan-trial:'])->group(function () {
        Route::post('start', [\App\Http\Controllers\PlanTrialController::class, 'start'])->name('start')->middleware('entitlements.unfrozen');
        Route::post('offer/dismiss', [\App\Http\Controllers\PlanTrialController::class, 'dismissOffer'])->name('offer.dismiss');
        Route::post('ended-notice/dismiss', [\App\Http\Controllers\PlanTrialController::class, 'dismissEnded'])->name('ended-notice.dismiss');
    });

    Route::prefix('/settings')->name('settings.')->group(function () {
        Route::patch('/profile', [ProfileController::class, 'update']);
        Route::patch('/password', [PasswordController::class, 'update']);

        Route::prefix('/tokens')->name('tokens.')->group(function () {
            Route::get('/', [TokenController::class, 'index'])->name('index');
            Route::post('/', [TokenController::class, 'store'])->name('store');
            Route::delete('{token}', [TokenController::class, 'destroy'])->name('destroy');
        });

        Route::prefix('/providers')->name('providers.')->group(function () {
            Route::delete('/{provider}', [OAuthProviderController::class, 'destroy'])->name('destroy');
        });

        Route::prefix('/two-factor')->name('two-factor.')->group(function () {
            Route::post('/enable', [\App\Http\Controllers\Settings\TwoFactorController::class, 'enable'])->name('enable');
            Route::post('/confirm', [\App\Http\Controllers\Settings\TwoFactorController::class, 'confirm'])->name('confirm');
            Route::post('/disable', [\App\Http\Controllers\Settings\TwoFactorController::class, 'disable'])->name('disable');
            Route::post('/recovery-codes', [\App\Http\Controllers\Settings\TwoFactorController::class, 'recoveryCodes'])->name('recovery-codes');
            Route::post('/recovery-codes/regenerate', [\App\Http\Controllers\Settings\TwoFactorController::class, 'regenerateRecoveryCodes'])->name('recovery-codes.regenerate');
        });
    });

    Route::prefix('subscription')->name('subscription.')->group(function () {
        Route::put('/update-customer-details', [SubscriptionController::class, 'updateBillingDetails'])->name('update-customer-details')
            ->middleware('entitlements.unfrozen');
        Route::get('/paddle-config', [SubscriptionController::class, 'paddleConfig'])->name('paddle-config');
        Route::post('/checkout/recovery/bootstrap', [SubscriptionController::class, 'checkoutRecoveryBootstrap'])
            ->name('checkout-recovery-bootstrap')->middleware('entitlements.unfrozen');
        Route::post('/checkout/{subscription}/{plan}/bootstrap', [SubscriptionController::class, 'checkoutBootstrap'])
            ->name('checkout-bootstrap')
            ->middleware('entitlements.unfrozen')
            ->where('subscription', '(' . implode('|', SubscriptionController::SUBSCRIPTION_NAMES) . ')')
            ->where('plan', '(' . implode('|', SubscriptionController::SUBSCRIPTION_PLANS) . ')');
        Route::get('/overview', [SubscriptionController::class, 'billingOverview'])->name('overview');
        // A partner's member discount, said in the plan modal before checkout.
        Route::get('/partner-offer', [SubscriptionController::class, 'partnerOffer'])->name('partner-offer');
        Route::get('/transactions/{transaction}/invoice', [SubscriptionController::class, 'transactionInvoice'])
            ->name('transaction-invoice');
        Route::get('/billing-portal', [SubscriptionController::class, 'billingPortal'])->name('billing-portal');
        Route::get('/users-count', [SubscriptionController::class, 'getUsersCount'])->name('users-count');
        Route::post('/upgrade-to-yearly', [SubscriptionController::class, 'upgradeToYearly'])->name('upgrade-to-yearly')->middleware('entitlements.unfrozen');
        Route::post('/change-plan', [SubscriptionController::class, 'changePlan'])->name('change-plan')->middleware('entitlements.unfrozen');
        Route::post('/cancel', [SubscriptionController::class, 'cancelSubscription'])->name('cancel')->middleware('entitlements.unfrozen');
        Route::post('/resume', [SubscriptionController::class, 'resumeSubscription'])->name('resume')->middleware('entitlements.unfrozen');

        // The nonprofit / student discount, asked for before paying. The
        // submission carries a proof file, so it gets its own budget well
        // below the shared API limit.
        Route::get('/discount-request', [\App\Http\Controllers\DiscountEligibilityController::class, 'show'])
            ->name('discount-request.show');
        Route::post('/discount-request', [\App\Http\Controllers\DiscountEligibilityController::class, 'store'])
            ->middleware(['throttle:5,60,discount-request-hour:', 'throttle:10,1440,discount-request-day:'])
            ->name('discount-request.store');
        Route::delete('/discount-request', [\App\Http\Controllers\DiscountEligibilityController::class, 'destroy'])
            ->middleware('throttle:10,60,discount-request-withdraw:')
            ->name('discount-request.destroy');
    });

    Route::get('open/forms/{form}/evidence-admission', [\App\Http\Controllers\Evidence\FormEvidenceAdmissionController::class, '__invoke'])
        ->name('evidence.admission')
        ->middleware('resolve.actor');

    Route::prefix('open/forms/{form}/submissions/{submission}/evidence')->name('evidence.submissions.')->middleware('resolve.actor')->group(function () {
        Route::get('/', [\App\Http\Controllers\Evidence\SubmissionEvidenceController::class, 'show'])->name('show');
        Route::get('package', [\App\Http\Controllers\Evidence\SubmissionEvidenceController::class, 'package'])->name('package');
        Route::get('certificate', [\App\Http\Controllers\Evidence\SubmissionEvidenceController::class, 'certificate'])->name('certificate');
        Route::post('copy-links', [\App\Http\Controllers\Evidence\SubmissionEvidenceController::class, 'copyLinks'])->name('copy-links');
        Route::post('cancel', [\App\Http\Controllers\Evidence\SubmissionEvidenceController::class, 'cancel'])->name('cancel');
    });

    Route::prefix('open')->name('open.')->group(function () {
        Route::get('/providers', [OAuthProviderController::class, 'index'])->name('providers');

        /*
         * "We couldn't find the integration we need" — sent from the catalogue
         * modal. Authenticated (the requester is read off the session), and
         * throttled with prefixed limiters so ordinary API traffic in the same
         * group can't burn the budget before the first submission.
         */
        Route::post(
            '/integrations/request',
            [\App\Http\Controllers\IntegrationRequestController::class, 'store']
        )->middleware(['throttle:5,1,integration-request-minute:', 'throttle:20,1440,integration-request-day:'])
            ->name('integrations.request');

        Route::get('/forms', [FormController::class, 'indexAll'])->name('forms.index-all')->middleware('resolve.actor');
        Route::get('/forms/{form}', [FormController::class, 'show'])->name('forms.show')->middleware('resolve.actor');

        // Formy dashboard endpoints — workspace resolved from CurrentActor.
        // Mirrored from api-mvp.php so the Hebrew dashboard's list/rename/visibility
        // surface keeps working when `formy.mvp_mode=false` (production default).
        Route::get('/dashboard/forms', [MvpDashboardFormController::class, 'index'])
            ->name('dashboard.forms.index')
            ->middleware('resolve.actor');
        Route::patch('/dashboard/forms/{form}/visibility', [MvpDashboardFormController::class, 'setVisibility'])
            ->name('dashboard.forms.visibility')
            ->middleware(['resolve.actor', 'throttle:formy.mvp.dashboard.write']);
        Route::patch('/dashboard/forms/{form}/rename', [MvpDashboardFormController::class, 'rename'])
            ->name('dashboard.forms.rename')
            ->middleware(['resolve.actor', 'throttle:formy.mvp.dashboard.write']);

        Route::prefix('workspaces')->name('workspaces.')->group(function () {
            Route::get('/', [WorkspaceController::class, 'index'])->name('index')->middleware('resolve.actor');
            Route::post('/create', [WorkspaceController::class, 'create'])
                ->name('create')
                ->middleware(['resolve.actor', 'throttle:formy.mvp.workspaces.create']);

            Route::prefix('/{workspace}')->group(function () {
                Route::get(
                    '/users',
                    [WorkspaceUserController::class, 'listUsers']
                )->name('users.index');
                Route::get(
                    '/invites',
                    [UserInviteController::class, 'listInvites']
                )->name('invites.index');

                // The owner's read-only view of their own audit trail. Gated
                // in the controller on workspace-admin role *and* entitlement;
                // during rollout the account feature flag is the only grant.
                Route::get(
                    '/activity-log',
                    [\App\Http\Controllers\Audit\WorkspaceActivityLogController::class, 'index']
                )->name('activity-log.index');

                // Formy: the enterprise contract's pooled AI and messaging
                // meters. Every member reads the pool; admins read who used it.
                Route::prefix('/enterprise')->name('enterprise.')->group(function () {
                    Route::get('/usage', [\App\Http\Controllers\Enterprise\EnterpriseUsageController::class, 'show'])
                        ->name('usage');
                    Route::get('/usage/breakdown', [\App\Http\Controllers\Enterprise\EnterpriseUsageController::class, 'breakdown'])
                        ->name('usage.breakdown');
                    Route::get('/usage/export', [\App\Http\Controllers\Enterprise\EnterpriseUsageController::class, 'export'])
                        ->middleware('throttle:20,1,enterprise-usage-export:')
                        ->name('usage.export');
                    // The quarterly reports, for the customer's admins.
                    Route::get('/reports', [\App\Http\Controllers\Enterprise\EnterpriseReportController::class, 'index'])
                        ->name('reports');
                    Route::get('/reports/{report}/download', [\App\Http\Controllers\Enterprise\EnterpriseReportController::class, 'download'])
                        ->whereNumber('report')
                        ->middleware('throttle:20,1,enterprise-report-download:')
                        ->name('reports.download');
                });

                // Each call can mail an invite. Bounded per user so a
                // workspace admin account cannot be used to flood an inbox
                // from Formy's sending domain.
                Route::post(
                    '/users/add',
                    [WorkspaceUserController::class, 'addUser']
                )->middleware('throttle:30,60,workspace-user-add:')->name('users.add');

                Route::delete(
                    '/users/{user}/remove',
                    [WorkspaceUserController::class, 'removeUser']
                )->name('users.remove');

                Route::post(
                    '/invites/{inviteId}/resend',
                    [UserInviteController::class, 'resendInvite']
                )->middleware('throttle:10,60,workspace-invite-resend:')->name('invites.resend');

                Route::delete(
                    '/invites/{inviteId}/cancel',
                    [UserInviteController::class, 'cancelInvite']
                )->name('invites.cancel');

                // Formy: the workspace address book. Scoped under the
                // workspace rather than the user because a contact belongs to
                // the team, not to whoever happened to type it in.
                Route::prefix('/contacts')->name('contacts.')->group(function () {
                    Route::get('/', [ContactController::class, 'index'])->name('index');
                    // Both sit above `/{contact}` so the router does not read
                    // "export" as a contact id and 404 the download.
                    Route::get('/export', [ContactController::class, 'export'])->name('export');
                    Route::post('/import', [ContactController::class, 'import'])->name('import');
                    Route::post('/bulk', [ContactController::class, 'bulk'])->name('bulk');
                    Route::post('/', [ContactController::class, 'store'])->name('store');
                    Route::get('/{contact}', [ContactController::class, 'show'])->name('show');
                    Route::put('/{contact}', [ContactController::class, 'update'])->name('update');
                    Route::delete('/{contact}', [ContactController::class, 'destroy'])->name('destroy');
                });

                // Formy: bulk send. Estimate is separate and read-only so
                // the cost — and any blocker — can be shown before anything is
                // created.
                Route::prefix('/bulk-sends')->name('bulk-sends.')->group(function () {
                    Route::get('/', [BulkSendController::class, 'index'])->name('index');
                    Route::post('/estimate', [BulkSendController::class, 'estimate'])->name('estimate');
                    // Declared before `/{bulkSend}` so the literal segment is
                    // not swallowed by the model binding.
                    Route::get('/forms', [BulkSendController::class, 'forms'])->name('forms');
                    Route::post('/recipient-step', [BulkSendController::class, 'ensureRecipientStep'])->name('recipient-step');
                    Route::post('/', [BulkSendController::class, 'store'])->name('store');
                    Route::get('/{bulkSend}', [BulkSendController::class, 'show'])->name('show');
                    Route::post('/{bulkSend}/send', [BulkSendController::class, 'send'])->name('send');
                    Route::post('/{bulkSend}/schedule', [BulkSendController::class, 'schedule'])->name('schedule');
                    Route::post('/{bulkSend}/remind', [BulkSendController::class, 'remind'])->name('remind');
                });

                // Formy: annual report (דוח שנתי) remote signing for
                // representatives. Dark-launched: AnnualReportAccess decides,
                // and a closed gate answers 404 here (`access` excepted).
                Route::prefix('/annual-reports')->name('annual-reports.')->group(function () {
                    Route::get('/access', [\App\Http\Controllers\AnnualReport\AnnualReportController::class, 'access'])->name('access');
                    Route::get('/', [\App\Http\Controllers\AnnualReport\AnnualReportController::class, 'index'])->name('index');
                    // Every send mails (and may text) a client.
                    Route::post('/', [\App\Http\Controllers\AnnualReport\AnnualReportController::class, 'store'])
                        ->middleware('throttle:' . (int) config('annual_report.throttle.sends_per_hour', 120) . ',60,annual-report-send:')
                        ->name('store');
                    Route::get('/{annualReport}', [\App\Http\Controllers\AnnualReport\AnnualReportController::class, 'show'])
                        ->whereUuid('annualReport')->name('show');
                    Route::post('/{annualReport}/resend', [\App\Http\Controllers\AnnualReport\AnnualReportController::class, 'resend'])
                        ->whereUuid('annualReport')
                        ->middleware('throttle:' . (int) config('annual_report.throttle.sends_per_hour', 120) . ',60,annual-report-send:')
                        ->name('resend');
                    Route::post('/{annualReport}/cancel', [\App\Http\Controllers\AnnualReport\AnnualReportController::class, 'cancel'])
                        ->whereUuid('annualReport')->name('cancel');
                    Route::get('/{annualReport}/signed-pdf', [\App\Http\Controllers\AnnualReport\AnnualReportController::class, 'signedPdf'])
                        ->whereUuid('annualReport')->name('signed-pdf');
                });

                Route::prefix('/contact-groups')->name('contact-groups.')->group(function () {
                    Route::get('/', [ContactGroupController::class, 'index'])->name('index');
                    Route::post('/', [ContactGroupController::class, 'store'])->name('store');
                    Route::put('/{contactGroup}', [ContactGroupController::class, 'update'])->name('update');
                    Route::delete('/{contactGroup}', [ContactGroupController::class, 'destroy'])->name('destroy');
                });

                Route::put(
                    '/users/{user}/update-role',
                    [WorkspaceUserController::class, 'updateUserRole']
                )->name('users.update-role');

                // leave workspace route
                Route::post(
                    '/leave',
                    [WorkspaceUserController::class, 'leaveWorkspace']
                )->name('leave');

                Route::get(
                    '/forms',
                    [FormController::class, 'index']
                )->name('forms.index')->middleware('resolve.actor');

                // Phase 5d — list soft-deleted forms scoped to the current creator.
                Route::get(
                    '/forms/trashed',
                    [\App\Http\Controllers\Forms\TrashedFormsController::class, 'index']
                )->name('forms.trashed')->middleware('resolve.actor');

                // Bulk trash lifecycle (workspace-scoped so the "all" sentinel
                // can resolve the full trash for empty-trash / restore-all).
                Route::post(
                    '/forms/trashed/restore',
                    [\App\Http\Controllers\Forms\TrashedFormsController::class, 'bulkRestore']
                )->name('forms.trashed.restore-bulk')->middleware('resolve.actor');
                Route::post(
                    '/forms/trashed/force-delete',
                    [\App\Http\Controllers\Forms\TrashedFormsController::class, 'bulkForceDelete']
                )->name('forms.trashed.force-delete-bulk')->middleware('resolve.actor');

                Route::put('/custom-domains', [WorkspaceController::class, 'saveCustomDomain'])->name('save-custom-domains');
                Route::put('/email-settings', [WorkspaceController::class, 'saveEmailSettings'])->name('save-email-settings');
                Route::put('/custom-code-settings', [WorkspaceController::class, 'saveCustomCodeSettings'])->name('save-custom-code-settings');
                Route::put('/brand', [WorkspaceController::class, 'saveBrandSettings'])->name('save-brand');
                Route::put('/external-file-link-settings', [WorkspaceController::class, 'saveExternalFileLinkSettings'])->name('save-external-file-link-settings');
                Route::put('/', [WorkspaceController::class, 'update'])->name('update');
                Route::delete('/', [WorkspaceController::class, 'delete'])->name('delete');

                // CashCow stores linked to this workspace. Admin-only (checked in the
                // controller) and outside every availability gate: this is how a
                // workspace takes a store back out.
                Route::prefix('cashcow-stores')->name('cashcow-stores.')->group(function () {
                    Route::get('/', [WorkspaceCashCowStoreController::class, 'index'])->name('index');
                    Route::delete('/{store}', [WorkspaceCashCowStoreController::class, 'destroy'])
                        ->whereNumber('store')->name('destroy');
                });

                // Connecting Morning by approval. Declared before the
                // connection routes so `/{morningConnection}` never reads
                // "connect" or "approval-requests" as a connection id, and
                // outside their limiter: a screen polling for an approval
                // must not eat the budget of the credential endpoints.
                Route::prefix('morning-connections')->name('morning-connections.')
                    ->group(function () {
                        Route::get('/connect', [MorningPartnerController::class, 'connect'])
                            ->middleware('throttle:formy.morning.partner.status')->name('connect');
                        // Each request makes Morning send a real email and
                        // spends Formy's shared daily connection quota.
                        Route::post('/approval-requests', [MorningPartnerController::class, 'store'])
                            ->middleware('throttle:formy.morning.partner.requests')->name('approval-requests.store');
                        Route::get('/approval-requests/{attempt}', [MorningPartnerController::class, 'show'])
                            ->middleware('throttle:formy.morning.partner.status')->name('approval-requests.show');
                        Route::post('/approval-requests/{attempt}/cancel', [MorningPartnerController::class, 'cancel'])
                            ->middleware('throttle:formy.morning.connections')->name('approval-requests.cancel');
                        Route::post('/approval-requests/{attempt}/resend', [MorningPartnerController::class, 'resend'])
                            ->middleware('throttle:formy.morning.partner.requests')->name('approval-requests.resend');
                    });

                // Morning (חשבונית ירוקה) accounting connections. Admin-only
                // and gated by MorningAvailability inside the controller;
                // throttled because each action handles a live API key.
                Route::prefix('morning-connections')->name('morning-connections.')
                    ->middleware('throttle:formy.morning.connections')
                    ->group(function () {
                        Route::get('/', [MorningConnectionController::class, 'index'])->name('index');
                        // Sits above `/{morningConnection}` so the router never
                        // reads "setup-request" as a connection id.
                        //
                        // Keep the mail budget independent from other numeric
                        // limiters; every accepted call lands in a human mailbox.
                        Route::post(
                            '/setup-request',
                            [MorningConnectionController::class, 'requestSetup'],
                        )->middleware('throttle:3,60,morning-setup-request:')->name('setup-request');
                        Route::get('/{morningConnection}', [MorningConnectionController::class, 'show'])->name('show');
                        Route::put('/{morningConnection}', [MorningConnectionController::class, 'update'])->name('update');
                        Route::post('/{morningConnection}/test', [MorningConnectionController::class, 'test'])->name('test');
                        Route::get('/{morningConnection}/disconnect-impact', [MorningConnectionController::class, 'disconnectImpact'])
                            ->name('disconnect-impact');
                        Route::post('/{morningConnection}/move-forms', [MorningConnectionController::class, 'moveForms'])
                            ->name('move-forms');
                        Route::post('/{morningConnection}/sample-preview', [MorningConnectionController::class, 'samplePreview'])
                            ->middleware('throttle:formy.morning.previews')->name('sample-preview');
                        Route::delete('/{morningConnection}', [MorningConnectionController::class, 'destroy'])->name('destroy');
                    });

                // Payment connections: the workspace's own Cardcom terminals.
                // Members may list them (the form editor picks one); admins
                // manage them. Availability is checked in the controller, and
                // listing and disconnecting stay reachable once something is
                // stored. Every write exercises live credentials, hence the
                // per-user and per-workspace limiter.
                Route::prefix('payment-connections')->name('payment-connections.')->group(function () {
                    Route::get('/', [PaymentConnectionController::class, 'index'])
                        ->middleware('throttle:formy.payments.status')->name('index');
                    Route::middleware('throttle:formy.payments.connections')->group(function () {
                        Route::post('/', [PaymentConnectionController::class, 'store'])->name('store');
                        Route::patch('/{paymentConnection}', [PaymentConnectionController::class, 'update'])
                            ->whereUuid('paymentConnection')->name('update');
                        Route::post('/{paymentConnection}/check', [PaymentConnectionController::class, 'check'])
                            ->whereUuid('paymentConnection')->name('check');
                        Route::delete('/{paymentConnection}', [PaymentConnectionController::class, 'destroy'])
                            ->whereUuid('paymentConnection')->name('destroy');
                    });
                });

                // OIDC Connections
                Route::prefix('oidc-connections')->name('oidc-connections.')->group(function () {
                    Route::get('/', [\App\Http\Controllers\Settings\OidcConnectionController::class, 'index'])->name('index');
                    Route::post('/', [\App\Http\Controllers\Settings\OidcConnectionController::class, 'store'])->name('store');
                    Route::get('/{connection}', [\App\Http\Controllers\Settings\OidcConnectionController::class, 'show'])->name('show');
                    Route::patch('/{connection}', [\App\Http\Controllers\Settings\OidcConnectionController::class, 'update'])->name('update');
                    Route::delete('/{connection}', [\App\Http\Controllers\Settings\OidcConnectionController::class, 'destroy'])->name('destroy');
                });

                Route::get('form-stats/{form}', [FormStatsController::class, 'getFormStats'])->name('form.stats');
                Route::get('form-stats-details/{form}', [FormStatsController::class, 'getFormStatsDetails'])->name('form.stats-details');
                Route::get('form-summary/{form}', [FormStatsController::class, 'getFormSummary'])->name('form.summary');
                Route::get('form-summary/{form}/fields/{fieldId}/values', [FormStatsController::class, 'getFieldValues'])->name('form.summary.field-values');
                Route::get('form-summary/{form}/fields/{fieldId}/breakdown', [FormStatsController::class, 'getFieldBreakdown'])->name('form.summary.field-breakdown');
                Route::get('form-versions/{form}', [\App\Http\Controllers\Forms\FormVersionController::class, 'index'])->name('form.versions');
                Route::post('form-versions/{form}/{version}/restore', [\App\Http\Controllers\Forms\FormVersionController::class, 'restore'])->name('form.versions.restore');
                Route::get('pdf-templates/{form}', [\App\Http\Controllers\Forms\PdfTemplateController::class, 'index'])->name('form.pdf-templates');
                Route::post('pdf-templates/{form}', [\App\Http\Controllers\Forms\PdfTemplateController::class, 'store'])->name('form.pdf-templates.store');
                Route::put('pdf-templates/{form}/{pdfTemplate}', [\App\Http\Controllers\Forms\PdfTemplateController::class, 'update'])->name('form.pdf-templates.update');
                Route::delete('pdf-templates/{form}/{pdfTemplate}', [\App\Http\Controllers\Forms\PdfTemplateController::class, 'destroy'])->name('form.pdf-templates.destroy');

                // Dashboard redesign — recent-activity feed (latest completed
                // submissions across the workspace, metadata only).
                Route::get('activity', [WorkspaceActivityController::class, 'index'])
                    ->name('activity')->middleware('resolve.actor');

                // Dashboard redesign — form folders (workspace-scoped CRUD).
                Route::prefix('folders')->name('folders.')->group(function () {
                    Route::get('/', [FolderController::class, 'index'])->name('index')->middleware('resolve.actor');
                    Route::post('/', [FolderController::class, 'store'])
                        ->name('store')->middleware(['resolve.actor', 'throttle:formy.mvp.dashboard.write']);
                    Route::put('/{folder}', [FolderController::class, 'update'])
                        ->name('update')->middleware(['resolve.actor', 'throttle:formy.mvp.dashboard.write']);
                    Route::delete('/{folder}', [FolderController::class, 'destroy'])
                        ->name('destroy')->middleware(['resolve.actor', 'throttle:formy.mvp.dashboard.write']);
                });
            });
        });

        Route::prefix('forms')->name('forms.')->group(function () {
            Route::post('/', [FormController::class, 'store'])->name('store')->middleware('resolve.actor');
            Route::post('/import', [\App\Http\Controllers\Forms\FormImportController::class, 'store'])->name('import')->middleware('resolve.actor');
            // Dashboard redesign — multi-select bulk operations. Registered
            // before the `/{form}` wildcards so `bulk` is never treated as a
            // form slug.
            Route::post('/bulk/{workspace}', [FormController::class, 'bulk'])
                ->name('bulk')->middleware(['resolve.actor', 'throttle:formy.mvp.dashboard.write']);

            // Formy — find & replace across a workspace's forms, and bulk
            // export of print-ready PDFs. Both are start/poll/(download)
            // because either can span hundreds of forms. Declared before the
            // `/{form}` wildcards for the same reason `bulk` is.
            Route::post('/bulk-replace/{workspace}/preview', [\App\Http\Controllers\Forms\FormBulkTextReplaceController::class, 'preview'])
                ->name('bulk-replace.preview')->middleware(['resolve.actor', 'throttle:formy.mvp.dashboard.write']);
            Route::post('/bulk-replace/{workspace}', [\App\Http\Controllers\Forms\FormBulkTextReplaceController::class, 'store'])
                ->name('bulk-replace')->middleware(['resolve.actor', 'throttle:formy.mvp.dashboard.write']);
            Route::get('/bulk-replace/{workspace}/status/{jobId}', [\App\Http\Controllers\Forms\FormBulkTextReplaceController::class, 'status'])
                ->withoutMiddleware(['throttle:formy.api'])
                ->middleware(['resolve.actor', 'throttle:export-status'])
                ->name('bulk-replace.status');

            Route::post('/bulk-notice/{workspace}/preview', [\App\Http\Controllers\Forms\FormBulkNoticeController::class, 'preview'])
                ->name('bulk-notice.preview')->middleware(['resolve.actor', 'throttle:formy.mvp.dashboard.write']);
            Route::post('/bulk-notice/{workspace}', [\App\Http\Controllers\Forms\FormBulkNoticeController::class, 'store'])
                ->name('bulk-notice')->middleware(['resolve.actor', 'throttle:formy.mvp.dashboard.write']);
            Route::get('/bulk-notice/{workspace}/status/{jobId}', [\App\Http\Controllers\Forms\FormBulkNoticeController::class, 'status'])
                ->withoutMiddleware(['throttle:formy.api'])
                ->middleware(['resolve.actor', 'throttle:export-status'])
                ->name('bulk-notice.status');

            Route::post('/bulk-undo/{workspace}/preview', [\App\Http\Controllers\Forms\FormBulkUndoController::class, 'preview'])
                ->name('bulk-undo.preview')->middleware(['resolve.actor', 'throttle:formy.mvp.dashboard.write']);
            Route::post('/bulk-undo/{workspace}', [\App\Http\Controllers\Forms\FormBulkUndoController::class, 'store'])
                ->name('bulk-undo')->middleware(['resolve.actor', 'throttle:formy.mvp.dashboard.write']);
            Route::get('/bulk-undo/{workspace}/status/{jobId}', [\App\Http\Controllers\Forms\FormBulkUndoController::class, 'status'])
                ->withoutMiddleware(['throttle:formy.api'])
                ->middleware(['resolve.actor', 'throttle:export-status'])
                ->name('bulk-undo.status');

            Route::post('/bulk-import/{workspace}', [\App\Http\Controllers\Forms\FormBulkImportController::class, 'store'])
                ->withoutMiddleware(['throttle:formy.api'])
                ->middleware(['resolve.actor', 'throttle:ai-import-documents'])
                ->name('bulk-import');
            Route::post('/bulk-import/{workspace}/status', [\App\Http\Controllers\Forms\FormBulkImportController::class, 'status'])
                ->withoutMiddleware(['throttle:formy.api'])
                ->middleware(['resolve.actor', 'throttle:export-status'])
                ->name('bulk-import.status');

            Route::post('/bulk-pdf/{workspace}', [\App\Http\Controllers\Forms\FormBulkPdfExportController::class, 'store'])
                ->withoutMiddleware(['throttle:formy.api'])
                ->middleware(['resolve.actor', 'throttle:export'])
                ->name('bulk-pdf');
            Route::get('/bulk-pdf/{workspace}/status/{jobId}', [\App\Http\Controllers\Forms\FormBulkPdfExportController::class, 'status'])
                ->withoutMiddleware(['throttle:formy.api'])
                ->middleware(['resolve.actor', 'throttle:export-status'])
                ->name('bulk-pdf.status');
            Route::get('/bulk-pdf/{workspace}/download/{jobId}', [\App\Http\Controllers\Forms\FormBulkPdfExportController::class, 'download'])
                ->middleware('signed.public')
                ->withoutMiddleware(['auth.multi'])
                ->name('bulk-pdf.download');
            Route::patch('/{form}/pin', [FormController::class, 'togglePin'])
                ->name('pin')->middleware(['resolve.actor', 'throttle:formy.mvp.dashboard.write']);
            Route::post('/{form}/workspace/{workspace}', [FormController::class, 'updateWorkspace'])->name('workspace.update')->middleware('resolve.actor');
            Route::put('/{form}', [FormController::class, 'update'])->name('update')->middleware('resolve.actor');
            Route::delete('/{form}', [FormController::class, 'destroy'])->name('destroy')->middleware('resolve.actor');
            Route::get('/{form}/mobile-editor-email', [FormController::class, 'mobileEditorEmail'])->name('mobile-editor-email')->middleware(['resolve.actor', 'throttle:formy.forms.mobile-editor-email']);

            // Formy — blank-form PDF download. Same two-step shape as the
            // submission PDF: an authenticated call mints a short-lived signed
            // URL, and the browser follows it as a real file download.
            Route::get('/{form}/pdf-link', [\App\Http\Controllers\Forms\FormPdfController::class, 'link'])
                ->name('pdf-link')->middleware('resolve.actor');
            Route::get('/{form}/pdf', [\App\Http\Controllers\Forms\FormPdfController::class, 'download'])
                ->middleware('signed.public')
                ->withoutMiddleware(['auth.multi'])
                ->name('pdf');

            // The signing chain is replaced as a whole rather than patched row
            // by row: "manager, then director" is one configuration, and a
            // half-saved chain routes to the first person and then stops.
            Route::post('/{form}/document-template', [\App\Http\Controllers\Forms\FormDocumentTemplateController::class, 'store'])
                ->name('document-template.store')->middleware(['resolve.actor', 'throttle:public-uploads']);
            Route::put('/{form}/document-template', [\App\Http\Controllers\Forms\FormDocumentTemplateController::class, 'update'])
                ->name('document-template.update')->middleware('resolve.actor');
            Route::delete('/{form}/document-template', [\App\Http\Controllers\Forms\FormDocumentTemplateController::class, 'destroy'])
                ->name('document-template.destroy')->middleware('resolve.actor');
            Route::get('/{form}/document-template/source/{source}', [\App\Http\Controllers\Forms\FormDocumentTemplateController::class, 'source'])
                ->whereUuid('source')->middleware('signed.public')->withoutMiddleware(['auth.multi'])
                ->name('document-template.source');

            Route::get('/{id}/signing-steps', [\App\Http\Controllers\Forms\FormSigningStepController::class, 'index'])
                ->name('signing-steps.index')->middleware('resolve.actor');
            Route::put('/{id}/signing-steps', [\App\Http\Controllers\Forms\FormSigningStepController::class, 'update'])
                ->name('signing-steps.update')->middleware('resolve.actor');

            // What an owner can do to a chain already in flight. Without these
            // the dashboard is a window: they watch a document sit with a
            // manager who has left the company and can do nothing about it.
            Route::prefix('/{id}/signing-flow/{submissionId}')->name('signing-flow.')
                ->middleware('throttle:formy.signing.manage')->group(function () {
                    Route::post('/remind', [\App\Http\Controllers\Forms\SigningFlowManagementController::class, 'remind'])
                        ->name('remind')->middleware('resolve.actor');
                    Route::post('/cancel', [\App\Http\Controllers\Forms\SigningFlowManagementController::class, 'cancel'])
                        ->name('cancel')->middleware('resolve.actor');
                    Route::post('/resume', [\App\Http\Controllers\Forms\SigningFlowManagementController::class, 'resume'])
                        ->name('resume')->middleware('resolve.actor');
                    Route::post('/participants/{participantId}/reassign', [\App\Http\Controllers\Forms\SigningFlowManagementController::class, 'reassign'])
                        ->name('reassign')->middleware('resolve.actor');
                    // Every version of the document, not just its final state.
                    Route::get('/archive', [\App\Http\Controllers\Forms\SigningFlowManagementController::class, 'archive'])
                        ->name('archive')->middleware('resolve.actor');
                });

            Route::prefix('/{form}/submissions')->name('submissions.')->group(function () {
                Route::get('/', [FormSubmissionController::class, 'submissions'])->name('index')->middleware('resolve.actor');
                Route::get('/{submission_id}', [FormSubmissionController::class, 'show'])
                    ->whereNumber('submission_id')->name('show')->middleware('resolve.actor');
                Route::put('/{submission_id}', [FormSubmissionController::class, 'update'])->whereNumber('submission_id')->name('update');
                Route::prefix('/{submission_id}')->whereNumber('submission_id')
                    ->middleware(['auth', 'throttle:public-uploads'])->group(function () {
                        Route::post('/upload-file', [\App\Http\Controllers\Content\FileUploadController::class, 'upload'])->name('upload-file');
                        Route::post('/signed-storage-url', [\App\Http\Controllers\Content\SignedStorageUrlController::class, 'store'])->name('signed-storage-url');
                        Route::post('/uploads/complete', [\App\Http\Controllers\Content\FileUploadController::class, 'complete'])->name('uploads.complete');
                    });
                Route::post('/export', [FormSubmissionController::class, 'export'])
                    ->withoutMiddleware(['throttle:formy.api'])
                    ->middleware('throttle:export')
                    ->name('export');
                Route::get('/export/status/{jobId}', [FormSubmissionController::class, 'exportStatus'])
                    ->withoutMiddleware(['throttle:formy.api'])
                    ->middleware('throttle:export-status')
                    ->name('export.status');
                Route::get('/export/download/{jobId}', [FormSubmissionController::class, 'exportDownload'])
                    ->middleware('signed.public')
                    ->withoutMiddleware(['auth.multi'])
                    ->name('export.download');
                Route::get('/file/{filename}', [FormSubmissionController::class, 'submissionFile'])
                    ->middleware('signed.public')
                    ->withoutMiddleware(['auth.multi'])
                    ->name('file');
                // Formy — re-mint a fresh signed URL for a submission file.
                // The links embedded in the listing response are short-lived,
                // so the dashboard asks for a new one right before it previews
                // or downloads a file instead of following a dead link.
                Route::get('/file-link', [FormSubmissionController::class, 'submissionFileLink'])
                    ->name('file-link')
                    ->middleware('resolve.actor');
                // Formy PDF feature: signed-URL only, public-form-friendly
                // (no auth.multi). The dashboard / public confirmation
                // page mints a TTL-bound URL via `URL::signedRoute`.
                Route::get('/{submission}/pdf', [FormSubmissionController::class, 'submissionPdf'])
                    ->middleware('signed.public')
                    ->withoutMiddleware(['auth.multi'])
                    ->name('pdf');
                // Formy PDF feature: authenticated JSON endpoint that
                // mints a short-lived signed URL pointing at the
                // streaming `pdf` route above. Used by the dashboard
                // and the public confirmation page.
                Route::get('/{submission_id}/pdf-link', [FormSubmissionController::class, 'submissionPdfLink'])
                    ->name('pdf-link')
                    ->middleware('resolve.actor');
                Route::delete('/{submission_id}', [FormSubmissionController::class, 'destroy'])->whereNumber('submission_id')->name('destroy');
                Route::post('/multi', [FormSubmissionController::class, 'destroyMulti'])->name('destroy-multi');
                // Formy payments: a response's payment, from the owner's side.
                // Checking asks Cardcom, so it has its own, tighter limit.
                Route::prefix('/{submission_id}/payment')->whereNumber('submission_id')->name('payment.')
                    ->group(function () {
                        Route::post('/check', [\App\Http\Controllers\Payments\FormSubmissionPaymentController::class, 'check'])
                            ->middleware('throttle:formy.payments.owner-checks')->name('check');
                        Route::post('/link', [\App\Http\Controllers\Payments\FormSubmissionPaymentController::class, 'link'])
                            ->middleware('throttle:formy.payments.owner')->name('link');
                        Route::post('/cancel', [\App\Http\Controllers\Payments\FormSubmissionPaymentController::class, 'cancel'])
                            ->middleware('throttle:formy.payments.owner')->name('cancel');
                    });
            });

            // Formy batch fill (מילוי מרוכז): the form's saved list, the dry
            // run that judges every row by the form's own rules, and the runs
            // that turn ticked rows into ordinary responses. The heavy calls
            // carry their own limits on top of the group's.
            Route::prefix('/{form}/batch-fill')->name('batch-fill.')->middleware('resolve.actor')->group(function () {
                $controller = \App\Http\Controllers\Forms\BatchFillController::class;
                Route::get('/', [$controller, 'show'])->name('show');
                Route::put('/list', [$controller, 'saveList'])
                    ->middleware('throttle:30,1,batch-fill-list:')->name('list.save');
                Route::delete('/list', [$controller, 'deleteList'])
                    ->middleware('throttle:30,1,batch-fill-list:')->name('list.delete');
                Route::post('/normalize', [$controller, 'normalize'])
                    ->middleware('throttle:30,1,batch-fill-normalize:')->name('normalize');
                Route::post('/check', [$controller, 'check'])
                    ->middleware('throttle:20,1,batch-fill-check:')->name('check');
                Route::get('/runs', [$controller, 'indexRuns'])->name('runs.index');
                Route::post('/runs', [$controller, 'storeRun'])
                    ->middleware('throttle:6,1,batch-fill-run:')->name('runs.store');
                Route::get('/runs/{run}', [$controller, 'showRun'])->whereUuid('run')->name('runs.show');
                Route::post('/runs/{run}/retry', [$controller, 'retryRun'])->whereUuid('run')
                    ->middleware('throttle:20,1,batch-fill-run-action:')->name('runs.retry');
                Route::post('/runs/{run}/resume', [$controller, 'resumeRun'])->whereUuid('run')
                    ->middleware('throttle:20,1,batch-fill-run-action:')->name('runs.resume');
                Route::post('/runs/{run}/cancel', [$controller, 'cancelRun'])->whereUuid('run')
                    ->middleware('throttle:20,1,batch-fill-run-action:')->name('runs.cancel');
            });

            // Form Admin tool
            Route::put(
                '/{form}/regenerate-link/{option}',
                [FormController::class, 'regenerateLink']
            )
                ->where('option', '(uuid|slug)')
                ->name('regenerate-link')
                ->middleware('resolve.actor');
            Route::post(
                '/{form}/duplicate',
                [FormController::class, 'duplicate']
            )->name('duplicate')->middleware('resolve.actor');

            // Acknowledge the record of what a save removed. Server-side rather
            // than a cookie: the record itself lives on the form, so dismissing
            // it on one machine has to settle it everywhere.
            Route::delete(
                '/{form}/plan-stripped-features',
                [FormController::class, 'dismissStrippedFeatures']
            )->name('plan-stripped-features.dismiss')->middleware('resolve.actor');

            // Phase 5d — trash lifecycle (slug-addressed to work on soft-deleted rows).
            Route::post(
                '/{slug}/restore',
                [\App\Http\Controllers\Forms\TrashedFormsController::class, 'restore']
            )->name('restore')->middleware('resolve.actor');
            Route::delete(
                '/{slug}/force',
                [\App\Http\Controllers\Forms\TrashedFormsController::class, 'forceDelete']
            )->name('force-delete')->middleware('resolve.actor');

            // Assets & uploaded files
            Route::post(
                '/assets/upload',
                [FormController::class, 'uploadAsset']
            )->middleware('throttle:public-uploads')->withoutMiddleware(['auth.multi'])->name('assets.upload');
            Route::get(
                '/{form}/uploaded-file/{filename}',
                [FormController::class, 'viewFile']
            )->name('uploaded_file')->middleware('resolve.actor');

            // Integrations
            Route::post(
                '/webhooks/zapier',
                [FormZapierWebhookController::class, 'store']
            )->name('integrations.zapier-hooks.store');
            Route::delete(
                '/webhooks/zapier/{id}',
                [FormZapierWebhookController::class, 'delete']
            )->name('integrations.zapier-hooks.delete');
            Route::get(
                '/{form}/integrations',
                [FormIntegrationsController::class, 'index']
            )->name('integrations.index');
            Route::get(
                '/{form}/integrations/google-sheets/link-options',
                [FormIntegrationsController::class, 'sheetsLinkOptions']
            )->name('integrations.sheets-link-options');
            Route::get(
                '/{form}/email-fields/{fieldId}/submission-copy',
                [EmailFieldSubmissionCopyController::class, 'show']
            )->name('submission-copy.show');
            Route::put(
                '/{form}/email-fields/{fieldId}/submission-copy',
                [EmailFieldSubmissionCopyController::class, 'update']
            )->name('submission-copy.update');
            // Running numbers: the next number, prefix and padding, applied
            // together under the definition lock (FormAutoNumbering).
            Route::get(
                '/{form}/auto-number',
                [\App\Http\Controllers\Forms\FormAutoNumberController::class, 'show']
            )->name('auto-number.show');
            Route::post(
                '/{form}/auto-number/preview',
                [\App\Http\Controllers\Forms\FormAutoNumberController::class, 'preview']
            )->middleware('throttle:60,1,auto-number-preview:')->name('auto-number.preview');
            Route::put(
                '/{form}/auto-number',
                [\App\Http\Controllers\Forms\FormAutoNumberController::class, 'update']
            )->middleware('resolve.actor')->name('auto-number.update');
            Route::post(
                '/{form}/integrations',
                [FormIntegrationsController::class, 'create']
            )->name('integrations.create');
            Route::put(
                '/{form}/integrations/{integrationid}',
                [FormIntegrationsController::class, 'update']
            )->name('integrations.update');
            Route::put(
                '/{form}/integrations/{integrationid}/status',
                [FormIntegrationsController::class, 'updateStatus']
            )->name('integrations.status');
            Route::delete(
                '/{form}/integrations/{integrationid}',
                [FormIntegrationsController::class, 'destroy']
            )->name('integrations.destroy');
            Route::get(
                '/{form}/integrations/{integrationid}/events',
                [FormIntegrationsEventController::class, 'index']
            )->name('integrations.events');

            // What the form is offering respondents on the author's behalf.
            // Read plus two writes, because the only stored state is the
            // author's refusals — the suggestions themselves are derived.
            Route::get(
                '/{form}/past-answer-suggestions',
                [PastAnswerSuggestionController::class, 'index']
            )->name('past-answer-suggestions.index');
            Route::post(
                '/{form}/past-answer-suggestions/dismiss',
                [PastAnswerSuggestionController::class, 'dismiss']
            )->name('past-answer-suggestions.dismiss');
            Route::post(
                '/{form}/past-answer-suggestions/restore',
                [PastAnswerSuggestionController::class, 'restore']
            )->name('past-answer-suggestions.restore');

            // Google Sheets destination picker. The literal `google-sheets`
            // segment means the generic `{integrationid}` routes above never
            // match these paths.
            Route::get(
                '/{form}/integrations/google-sheets/destinations',
                [GoogleSheetsDestinationController::class, 'index']
            )->name('integrations.google-sheets.destinations');
            Route::get(
                '/{form}/integrations/google-sheets/destinations/{spreadsheetId}/sheets',
                [GoogleSheetsDestinationController::class, 'sheets']
            )->name('integrations.google-sheets.sheets');
            // Isolate each Picker budget from page-load traffic and from the other operation.
            Route::post(
                '/{form}/integrations/google-sheets/picker-session',
                [GoogleSheetsDestinationController::class, 'pickerSession']
            )->name('integrations.google-sheets.picker-session')->middleware('throttle:20,1,google-sheets-picker-session:');
            Route::post(
                '/{form}/integrations/google-sheets/picker-selection',
                [GoogleSheetsDestinationController::class, 'pickerSelection']
            )->name('integrations.google-sheets.picker-selection')->middleware('throttle:20,1,google-sheets-picker-selection:');
            Route::prefix('/{form}/integrations/{integrationid}/sheets-columns')
                ->middleware('throttle:10,1,google-sheets-columns:')
                ->group(function () {
                    $controller = \App\Http\Controllers\Forms\Integration\GoogleSheetsColumnsController::class;
                    Route::get('/preflight', [$controller, 'preflight']);
                    Route::post('/remove', [$controller, 'remove']);
                    Route::post('/recover', [$controller, 'recover']);
                    Route::post('/cancel', [$controller, 'cancel']);
                    Route::post('/recheck', [$controller, 'recheck']);
                });
            Route::post(
                '/{form}/integrations/morning/preview',
                MorningPreviewController::class
            )->middleware('throttle:formy.morning.previews')->name('integrations.morning.preview');

            // Morning issuance audit trail. Read is cheap; every write is
            // rate limited because each one can reach the provider.
            Route::prefix('/{form}/integrations/morning/issuances')
                ->name('integrations.morning.issuances.')
                ->group(function () {
                    Route::get('/', [MorningIssuanceController::class, 'index'])->name('index');
                    Route::get('/paused', [MorningIssuanceController::class, 'pausedSummary'])
                        ->name('paused');

                    Route::middleware('throttle:formy.morning.recovery')->group(function () {
                        Route::post('/{issuance}/reconcile', [MorningIssuanceController::class, 'reconcile'])
                            ->name('reconcile');
                        Route::post('/{issuance}/link', [MorningIssuanceController::class, 'link'])
                            ->name('link');
                        Route::post('/{issuance}/retry', [MorningIssuanceController::class, 'retry'])
                            ->name('retry');
                        Route::post('/reprocess', [MorningIssuanceController::class, 'reprocess'])
                            ->name('reprocess');
                    });
                });
        });
    });

    // "עין שנייה" (proposal review): a back office drops signed insurance
    // proposals and gets a verdict, every problem pinned to its page, and a
    // message for the agent. `access` answers whether the caller may open it;
    // everything else sits behind `review.access` (a member of a workspace
    // on the `review:access` allowlist, or Formy staff; write access for
    // anything that is not a read; no new check for customers while Studio's
    // power switch is `off`). Contract: docs/features/proposal-review.mdx.
    Route::prefix('review/{workspace}')->name('review.')->where(['workspace' => '[0-9]+'])->middleware('resolve.actor')->group(function () {
        Route::get('/access', [\App\Http\Controllers\Review\ReviewAccessController::class, 'show'])->name('access');

        Route::middleware('review.access')->group(function () {
            Route::get('/documents', [\App\Http\Controllers\Review\ReviewDocumentController::class, 'index'])->name('documents.index');
            Route::post('/documents', [\App\Http\Controllers\Review\ReviewDocumentController::class, 'store'])
                ->middleware('throttle:30,1,review-upload:')->name('documents.store');
            Route::get('/documents/{document}', [\App\Http\Controllers\Review\ReviewDocumentController::class, 'show'])->name('documents.show');
            Route::patch('/documents/{document}', [\App\Http\Controllers\Review\ReviewDocumentController::class, 'update'])->name('documents.update');
            Route::delete('/documents/{document}', [\App\Http\Controllers\Review\ReviewDocumentController::class, 'destroy'])->name('documents.destroy');
            Route::post('/documents/{document}/recheck', [\App\Http\Controllers\Review\ReviewDocumentController::class, 'recheck'])
                ->middleware('throttle:30,1,review-upload:')->name('documents.recheck');
            Route::post('/documents/{document}/retry', [\App\Http\Controllers\Review\ReviewDocumentController::class, 'retry'])
                ->middleware('throttle:30,1,review-upload:')->name('documents.retry');
            Route::patch('/findings/{finding}', [\App\Http\Controllers\Review\ReviewFindingController::class, 'update'])->name('findings.update');
        });
    });

    // Document Studio (סטודיו מסמכים): a library of printable forms, bulk
    // changes from a free-text request, review and rollback. `access` answers
    // whether the caller may open it; everything else sits behind
    // `studio.access` (member + allowlisted workspace or Formy staff, and
    // write access for anything that is not a read). Contract:
    // docs/features/document-studio.mdx.
    // Ids are uuids (a check may also be a default's slug, a version is its
    // number): anything else is a 404 here, never a query PostgreSQL refuses.
    // One where(): a second would replace the first, not add to it.
    Route::prefix('studio/{workspace}')->name('studio.')->where(['workspace' => '[0-9]+'] + array_fill_keys(['document', 'run', 'item', 'turn', 'conversation', 'generated', 'template'], '[\da-fA-F]{8}-[\da-fA-F]{4}-[\da-fA-F]{4}-[\da-fA-F]{4}-[\da-fA-F]{12}'))->middleware('resolve.actor')->group(function () {
        Route::get('/access', [\App\Http\Controllers\Studio\StudioAccessController::class, 'show'])->name('access');

        Route::middleware('studio.access')->group(function () {
            // Studio is open: an engine is woken if the power switch let it sleep.
            Route::post('/wake', \App\Http\Controllers\Studio\StudioPowerWakeController::class)
                ->middleware('throttle:30,1,studio-wake:')->name('wake');
            Route::get('/documents', [\App\Http\Controllers\Studio\StudioDocumentController::class, 'index'])->name('documents.index');
            Route::post('/documents', [\App\Http\Controllers\Studio\StudioDocumentController::class, 'store'])->name('documents.store');
            Route::get('/documents/{document}', [\App\Http\Controllers\Studio\StudioDocumentController::class, 'show'])->name('documents.show');
            Route::delete('/documents/{document}', [\App\Http\Controllers\Studio\StudioDocumentController::class, 'destroy'])->name('documents.destroy');
            Route::post('/documents/{document}/rollback', [\App\Http\Controllers\Studio\StudioDocumentController::class, 'rollback'])->name('documents.rollback');
            Route::post('/documents/{document}/reinspect', [\App\Http\Controllers\Studio\StudioDocumentController::class, 'reinspect'])->name('documents.reinspect');
            Route::post('/documents/{document}/import-form', [\App\Http\Controllers\Studio\StudioDocumentController::class, 'importForm'])
                ->middleware('throttle:ai-import-documents')->name('documents.import-form');
            Route::get('/documents/{document}/versions/{version}/download', [\App\Http\Controllers\Studio\StudioDocumentController::class, 'download'])->name('documents.download');
            Route::get('/documents/{document}/versions/{version}/pages', [\App\Http\Controllers\Studio\StudioDocumentController::class, 'pages'])->name('documents.pages');

            Route::get('/runs', [\App\Http\Controllers\Studio\StudioRunController::class, 'index'])->name('runs.index');
            Route::post('/runs', [\App\Http\Controllers\Studio\StudioRunController::class, 'store'])->name('runs.store');
            Route::get('/runs/{run}', [\App\Http\Controllers\Studio\StudioRunController::class, 'show'])->name('runs.show');
            Route::patch('/runs/{run}/plan', [\App\Http\Controllers\Studio\StudioRunController::class, 'updatePlan'])->name('runs.plan');
            Route::get('/runs/{run}/occurrences', [\App\Http\Controllers\Studio\StudioRunController::class, 'occurrences'])->name('runs.occurrences');
            Route::post('/runs/{run}/preview', [\App\Http\Controllers\Studio\StudioRunController::class, 'preview'])->name('runs.preview');
            Route::post('/runs/{run}/start', [\App\Http\Controllers\Studio\StudioRunController::class, 'start'])->name('runs.start');
            Route::get('/runs/{run}/progress', [\App\Http\Controllers\Studio\StudioRunController::class, 'progress'])->name('runs.progress');
            Route::get('/runs/{run}/items', [\App\Http\Controllers\Studio\StudioRunController::class, 'items'])->name('runs.items');
            Route::post('/runs/{run}/cancel', [\App\Http\Controllers\Studio\StudioRunController::class, 'cancel'])->name('runs.cancel');
            Route::post('/runs/{run}/retry-failed', [\App\Http\Controllers\Studio\StudioRunController::class, 'retryFailed'])->name('runs.retry-failed');
            Route::post('/runs/{run}/approve-green', [\App\Http\Controllers\Studio\StudioRunController::class, 'approveGreen'])->name('runs.approve-green');
            Route::post('/runs/{run}/rollback', [\App\Http\Controllers\Studio\StudioRunController::class, 'rollback'])->name('runs.rollback');
            Route::post('/runs/{run}/items/{item}/approve', [\App\Http\Controllers\Studio\StudioRunItemController::class, 'approve'])->name('runs.items.approve');
            Route::post('/runs/{run}/items/{item}/reject', [\App\Http\Controllers\Studio\StudioRunItemController::class, 'reject'])->name('runs.items.reject');

            Route::post('/exports', [\App\Http\Controllers\Studio\StudioExportController::class, 'store'])->name('exports.store');
            Route::post('/exports/list', [\App\Http\Controllers\Studio\StudioListExportController::class, 'store'])->name('exports.list');
            Route::get('/exports/{export}', [\App\Http\Controllers\Studio\StudioExportController::class, 'show'])->name('exports.show');

            Route::get('/audit', [\App\Http\Controllers\Studio\StudioAuditController::class, 'index'])->name('audit.index');
            Route::get('/audit/export', [\App\Http\Controllers\Studio\StudioAuditController::class, 'export'])->name('audit.export');

            Route::get('/examples', [\App\Http\Controllers\Studio\StudioProfileController::class, 'examples'])->name('examples');
            Route::get('/profile', [\App\Http\Controllers\Studio\StudioProfileController::class, 'show'])->name('profile.show');
            Route::put('/profile', [\App\Http\Controllers\Studio\StudioProfileController::class, 'update'])->name('profile.update');
            Route::get('/checks', [\App\Http\Controllers\Studio\StudioCheckController::class, 'index'])->name('checks.index');
            Route::post('/checks', [\App\Http\Controllers\Studio\StudioCheckController::class, 'store'])->name('checks.store');
            Route::delete('/checks/{check}', [\App\Http\Controllers\Studio\StudioCheckController::class, 'destroy'])->name('checks.destroy');

            Route::get('/chat', [\App\Http\Controllers\Studio\StudioChatController::class, 'index'])->name('chat.index');
            Route::post('/chat', [\App\Http\Controllers\Studio\StudioChatController::class, 'store'])->name('chat.store');
            Route::get('/chat/turns/{turn}', [\App\Http\Controllers\Studio\StudioChatController::class, 'turn'])->name('chat.turns.show');
            Route::post('/chat/turns/{turn}/cancel', [\App\Http\Controllers\Studio\StudioChatController::class, 'cancel'])->name('chat.turns.cancel');
            Route::get('/chat/{conversation}', [\App\Http\Controllers\Studio\StudioChatController::class, 'show'])->name('chat.show');
            Route::post('/query', [\App\Http\Controllers\Studio\StudioChatController::class, 'query'])->name('query');

            Route::get('/templates', [\App\Http\Controllers\Studio\StudioTemplateController::class, 'index'])->name('templates.index');
            Route::post('/templates', [\App\Http\Controllers\Studio\StudioTemplateController::class, 'store'])->name('templates.store');
            Route::post('/templates/word', [\App\Http\Controllers\Studio\StudioTemplateController::class, 'storeWord'])->name('templates.word');
            Route::post('/templates/quick', [\App\Http\Controllers\Studio\StudioTemplateController::class, 'storeQuick'])->name('templates.quick');
            // Live typing: one engine drawing per change, cached; 60 a minute is a fast typist's ceiling.
            // Drawings are limited in the controller (an answer from the cache costs none); this is the ceiling on requests.
            Route::post('/templates/quick/preview', [\App\Http\Controllers\Studio\StudioTemplateController::class, 'quickPreview'])
                ->middleware('throttle:240,1,studio-template-preview:')->name('templates.quick.preview');
            Route::post('/templates/assets', [\App\Http\Controllers\Studio\StudioTemplateController::class, 'storeAsset'])->name('templates.assets');
            Route::post('/templates/quick/describe', [\App\Http\Controllers\Studio\StudioTemplateController::class, 'describe'])
                ->middleware('throttle:20,1,studio-template-describe:')->name('templates.quick.describe');
            // A header and footer from a file: both ask the engine, counted with the previews' drawings.
            Route::post('/templates/import/analyze', [\App\Http\Controllers\Studio\StudioTemplateImportController::class, 'analyze'])
                ->middleware('throttle:240,1,studio-template-preview:')->name('templates.import.analyze');
            Route::post('/templates/import/crop', [\App\Http\Controllers\Studio\StudioTemplateImportController::class, 'crop'])
                ->middleware('throttle:240,1,studio-template-preview:')->name('templates.import.crop');
            Route::get('/templates/{template}', [\App\Http\Controllers\Studio\StudioTemplateController::class, 'show'])->name('templates.show');
            Route::patch('/templates/{template}', [\App\Http\Controllers\Studio\StudioTemplateController::class, 'update'])->name('templates.update');
            Route::delete('/templates/{template}', [\App\Http\Controllers\Studio\StudioTemplateController::class, 'destroy'])->name('templates.destroy');
            Route::post('/templates/{template}/test', [\App\Http\Controllers\Studio\StudioTemplateController::class, 'test'])
                ->middleware('throttle:240,1,studio-template-preview:')->name('templates.test');
            Route::post('/templates/{template}/duplicate', [\App\Http\Controllers\Studio\StudioTemplateController::class, 'duplicate'])->name('templates.duplicate');
            Route::post('/templates/{template}/file', [\App\Http\Controllers\Studio\StudioTemplateController::class, 'replaceFile'])->name('templates.file');
            // Each message is a model call of up to a minute or two: a ceiling on requests, not on people typing.
            Route::post('/generate', [\App\Http\Controllers\Studio\StudioGenerateController::class, 'store'])
                ->middleware('throttle:30,1,studio-generate:')->name('generate');
            Route::get('/generated/{generated}', [\App\Http\Controllers\Studio\StudioGenerateController::class, 'show'])->name('generated.show');
            Route::post('/generated/{generated}/save', [\App\Http\Controllers\Studio\StudioGenerateController::class, 'save'])->name('generated.save');
            Route::post('/generated/{generated}/render', [\App\Http\Controllers\Studio\StudioGenerateController::class, 'render'])->name('generated.render');
        });
    });

    // Employee onboarding (קליטת עובדים): a private pilot behind the
    // `employee_onboarding` account flag. `employees.access` refuses a
    // non-member (403) and hides the product from a workspace without the
    // feature (404); `employees.access:<ability>` also checks the member's
    // product role. Contract: docs/features/employee-onboarding.mdx.
    Route::prefix('employees/{workspace}')->name('employees.')
        ->where(['workspace' => '[0-9]+', 'case' => '[0-9]+', 'item' => '[0-9]+', 'page' => '[0-9]+', 'documentType' => '[0-9]+', 'contractType' => '[0-9]+', 'member' => '[0-9]+', 'file' => '[\da-fA-F]{8}-[\da-fA-F]{4}-[\da-fA-F]{4}-[\da-fA-F]{4}-[\da-fA-F]{12}'])
        ->middleware('resolve.actor')->group(function () {
            Route::get('/access', [\App\Http\Controllers\Employees\EmployeesAccessController::class, 'show'])
                ->middleware('employees.access')->name('access');

            Route::middleware('employees.access:view')->group(function () {
                Route::get('/overview', [\App\Http\Controllers\Employees\EmployeesOverviewController::class, 'show'])->name('overview');
                Route::get('/cases', [\App\Http\Controllers\Employees\EmployeeCaseController::class, 'index'])->name('cases.index');
                Route::get('/cases/{case}', [\App\Http\Controllers\Employees\EmployeeCaseController::class, 'show'])->name('cases.show');
                Route::get('/cases/{case}/summary', [\App\Http\Controllers\Employees\EmployeeSummaryController::class, 'show'])->name('cases.summary');
                Route::get('/cases/{case}/summary.pdf', [\App\Http\Controllers\Employees\EmployeeDownloadController::class, 'summary'])
                    ->middleware('throttle:30,1,employees-pdf:')->name('cases.summary-pdf');
                Route::get('/events', [\App\Http\Controllers\Employees\EmployeeEventController::class, 'index'])->name('events.index');
                Route::get('/settings', [\App\Http\Controllers\Employees\EmployeeSettingsController::class, 'show'])->name('settings.show');
                Route::get('/document-types', [\App\Http\Controllers\Employees\EmployeeDocumentTypeController::class, 'index'])->name('document-types.index');
                Route::get('/contract-types', [\App\Http\Controllers\Employees\EmployeeContractTypeController::class, 'index'])->name('contract-types.index');
                Route::get('/members', [\App\Http\Controllers\Employees\EmployeeMemberController::class, 'index'])->name('members.index');
            });

            Route::middleware('employees.access:files')->group(function () {
                Route::get('/review-queue', [\App\Http\Controllers\Employees\EmployeeReviewController::class, 'queue'])->name('review.queue');
                Route::get('/cases/{case}/items/{item}/view', [\App\Http\Controllers\Employees\EmployeeFileController::class, 'viewItem'])->name('items.view');
                Route::get('/cases/{case}/items/{item}/download', [\App\Http\Controllers\Employees\EmployeeDownloadController::class, 'item'])
                    ->middleware('throttle:60,1,employees-pdf:')->name('items.download');
                Route::get('/cases/{case}/pages/{page}/download', [\App\Http\Controllers\Employees\EmployeeDownloadController::class, 'page'])
                    ->middleware('throttle:60,1,employees-pdf:')->name('pages.download');
                Route::get('/cases/{case}/download', [\App\Http\Controllers\Employees\EmployeeDownloadController::class, 'archive'])
                    ->middleware('throttle:20,1,employees-zip:')->name('cases.download');
                Route::post('/cases/{case}/files', [\App\Http\Controllers\Employees\EmployeeFileController::class, 'store'])
                    ->middleware('throttle:60,1,employees-upload:')->name('cases.files.store');
                Route::get('/cases/{case}/files/{file}', [\App\Http\Controllers\Employees\EmployeeFileController::class, 'show'])->name('cases.files.show');
                Route::delete('/cases/{case}/files/{file}', [\App\Http\Controllers\Employees\EmployeeFileController::class, 'destroy'])->name('cases.files.destroy');
                Route::post('/cases/{case}/files/{file}/confirm', [\App\Http\Controllers\Employees\EmployeeFileController::class, 'confirm'])->name('cases.files.confirm');
                Route::patch('/cases/{case}/pages/{page}', [\App\Http\Controllers\Employees\EmployeeFileController::class, 'movePage'])->name('pages.update');
            });

            Route::middleware('employees.access:create')->group(function () {
                Route::post('/cases', [\App\Http\Controllers\Employees\EmployeeCaseController::class, 'store'])->name('cases.store');
                Route::patch('/cases/{case}', [\App\Http\Controllers\Employees\EmployeeCaseController::class, 'update'])->name('cases.update');
                Route::post('/cases/bulk/parse', [\App\Http\Controllers\Employees\EmployeeBulkCaseController::class, 'parse'])
                    ->middleware('throttle:30,1,employees-bulk:')->name('cases.bulk.parse');
                Route::post('/cases/bulk', [\App\Http\Controllers\Employees\EmployeeBulkCaseController::class, 'store'])
                    ->middleware('throttle:30,1,employees-bulk:')->name('cases.bulk.store');
            });

            Route::middleware('employees.access:send')->group(function () {
                Route::post('/cases/remind', [\App\Http\Controllers\Employees\EmployeeSendController::class, 'remindMany'])
                    ->middleware('throttle:20,1,employees-send:')->name('cases.remind-many');
                Route::post('/cases/{case}/send', [\App\Http\Controllers\Employees\EmployeeSendController::class, 'send'])
                    ->middleware('throttle:60,1,employees-send:')->name('cases.send');
                Route::post('/cases/{case}/remind', [\App\Http\Controllers\Employees\EmployeeSendController::class, 'remind'])
                    ->middleware('throttle:60,1,employees-send:')->name('cases.remind');
                Route::post('/cases/{case}/links/revoke', [\App\Http\Controllers\Employees\EmployeeSendController::class, 'revoke'])->name('cases.links.revoke');
            });

            Route::middleware('employees.access:review')->group(function () {
                Route::post('/cases/{case}/items/{item}/approve', [\App\Http\Controllers\Employees\EmployeeReviewController::class, 'approve'])->name('items.approve');
                Route::post('/cases/{case}/items/{item}/reject', [\App\Http\Controllers\Employees\EmployeeReviewController::class, 'reject'])->name('items.reject');
                Route::post('/cases/{case}/items/{item}/reopen', [\App\Http\Controllers\Employees\EmployeeReviewController::class, 'reopen'])->name('items.reopen');
            });

            Route::middleware('employees.access:delete')->group(function () {
                Route::delete('/cases/{case}', [\App\Http\Controllers\Employees\EmployeeCaseController::class, 'destroy'])->name('cases.destroy');
            });

            Route::middleware('employees.access:settings')->group(function () {
                Route::put('/settings', [\App\Http\Controllers\Employees\EmployeeSettingsController::class, 'update'])->name('settings.update');
                Route::post('/settings/logo', [\App\Http\Controllers\Employees\EmployeeSettingsController::class, 'logo'])->name('settings.logo');
                Route::post('/document-types', [\App\Http\Controllers\Employees\EmployeeDocumentTypeController::class, 'store'])->name('document-types.store');
                Route::patch('/document-types/{documentType}', [\App\Http\Controllers\Employees\EmployeeDocumentTypeController::class, 'update'])->name('document-types.update');
                Route::delete('/document-types/{documentType}', [\App\Http\Controllers\Employees\EmployeeDocumentTypeController::class, 'destroy'])->name('document-types.destroy');
                Route::post('/document-types/{documentType}/import', [\App\Http\Controllers\Employees\EmployeeDocumentImportController::class, 'store'])
                    ->middleware('throttle:ai-import-documents')->name('document-types.import');
                Route::get('/document-types/{documentType}/import', [\App\Http\Controllers\Employees\EmployeeDocumentImportController::class, 'show'])->name('document-types.import.show');
                Route::post('/contract-types', [\App\Http\Controllers\Employees\EmployeeContractTypeController::class, 'store'])->name('contract-types.store');
                Route::patch('/contract-types/{contractType}', [\App\Http\Controllers\Employees\EmployeeContractTypeController::class, 'update'])->name('contract-types.update');
                Route::delete('/contract-types/{contractType}', [\App\Http\Controllers\Employees\EmployeeContractTypeController::class, 'destroy'])->name('contract-types.destroy');
                Route::post('/contract-types/bulk', [\App\Http\Controllers\Employees\EmployeeContractFileController::class, 'bulk'])
                    ->middleware('throttle:20,1,employees-contracts:')->name('contract-types.bulk');
                Route::get('/contract-types/{contractType}/file', [\App\Http\Controllers\Employees\EmployeeContractFileController::class, 'show'])->name('contract-types.file');
                Route::post('/contract-types/{contractType}/file', [\App\Http\Controllers\Employees\EmployeeContractFileController::class, 'store'])
                    ->middleware('throttle:20,1,employees-contracts:')->name('contract-types.file.store');
                Route::post('/sample', [\App\Http\Controllers\Employees\EmployeeSampleController::class, 'store'])
                    ->middleware('throttle:10,1,employees-sample:')->name('sample.store');
                Route::delete('/sample', [\App\Http\Controllers\Employees\EmployeeSampleController::class, 'destroy'])->name('sample.destroy');
            });

            Route::middleware('employees.access:roles')->group(function () {
                Route::put('/members/{member}', [\App\Http\Controllers\Employees\EmployeeMemberController::class, 'update'])->name('members.update');
            });
        });

    Route::group(['middleware' => 'moderator', 'prefix' => 'moderator'], function () {
        Route::post(
            'create-template',
            [\App\Http\Controllers\Admin\AdminController::class, 'createTemplate']
        );
        Route::get(
            'fetch-user/{identifier}',
            [\App\Http\Controllers\Admin\AdminController::class, 'fetchUser']
        );
        // A POST, so no link, image or prefetch can start a session as somebody
        // else: it mints that account's token and writes the audit log.
        Route::post(
            'impersonate/{user}',
            [\App\Http\Controllers\Admin\ImpersonationController::class, 'impersonate']
        );
        Route::patch(
            'apply-discount',
            [\App\Http\Controllers\Admin\AdminController::class, 'applyDiscount']
        )->middleware('entitlements.unfrozen');

        // Nonprofit / student discount requests: the review queue, the
        // decision, and an audited five-minute link to the proof.
        Route::get(
            'discount-requests',
            [\App\Http\Controllers\Admin\DiscountRequestReviewController::class, 'index']
        )->name('moderator.discount-requests.index');
        Route::post(
            'discount-requests/{discountRequest}/approve',
            [\App\Http\Controllers\Admin\DiscountRequestReviewController::class, 'approve']
        )->whereNumber('discountRequest')->middleware('entitlements.unfrozen')->name('moderator.discount-requests.approve');
        Route::post(
            'discount-requests/{discountRequest}/reject',
            [\App\Http\Controllers\Admin\DiscountRequestReviewController::class, 'reject']
        )->whereNumber('discountRequest')->name('moderator.discount-requests.reject');
        Route::post(
            'discount-requests/{discountRequest}/proof-link',
            [\App\Http\Controllers\Admin\DiscountRequestReviewController::class, 'proofLink']
        )->whereNumber('discountRequest')->name('moderator.discount-requests.proof-link');
        Route::patch(
            'extend-trial',
            [\App\Http\Controllers\Admin\AdminController::class, 'extendTrial']
        )->middleware('entitlements.unfrozen');
        Route::post(
            'grant-plan-subscription',
            [\App\Http\Controllers\Admin\AdminController::class, 'offerPlanSubscription']
        )->middleware('entitlements.unfrozen');
        Route::post(
            'self/plan-tier',
            [\App\Http\Controllers\Admin\AdminController::class, 'setSelfPlanTier']
        )->middleware('entitlements.unfrozen');
        Route::patch(
            'cancellation-subscription',
            [\App\Http\Controllers\Admin\AdminController::class, 'cancelSubscription']
        )->middleware('entitlements.unfrozen');
        Route::patch(
            'refund-payment',
            [\App\Http\Controllers\Admin\AdminController::class, 'refundPayment']
        )->middleware('entitlements.unfrozen');

        Route::patch(
            'send-password-reset-email',
            [\App\Http\Controllers\Admin\AdminController::class, 'sendPasswordResetEmail']
        );
        Route::post(
            'send-verification-email',
            [\App\Http\Controllers\Admin\AdminController::class, 'sendVerificationEmail']
        );

        Route::post(
            'block-user',
            [\App\Http\Controllers\Admin\AdminController::class, 'blockUser']
        );
        Route::post(
            'unblock-user',
            [\App\Http\Controllers\Admin\AdminController::class, 'unblockUser']
        );

        Route::post(
            'disable-two-factor-authentication',
            [\App\Http\Controllers\Admin\AdminController::class, 'disableTwoFactorAuthentication']
        );

        Route::post(
            'clear-user-cache',
            [\App\Http\Controllers\Admin\AdminController::class, 'clearUserCache']
        );

        Route::group(['prefix'  => 'billing'], function () {
            Route::get('{user}/customer', [\App\Http\Controllers\Admin\BillingController::class, 'getCustomer']);
            Route::patch('/customer', [\App\Http\Controllers\Admin\BillingController::class, 'updateCustomer'])
                ->middleware('entitlements.unfrozen');
            Route::get('{user}/subscriptions', [\App\Http\Controllers\Admin\BillingController::class, 'getSubscriptions']);
            Route::get('{user}/payments', [\App\Http\Controllers\Admin\BillingController::class, 'getPayments']);
        });

        Route::group(['prefix' => 'forms'], function () {
            Route::get('{user}/forms', [\App\Http\Controllers\Admin\FormController::class, 'getForms']);
            Route::get('{user}/deleted-forms', [\App\Http\Controllers\Admin\FormController::class, 'getDeletedForms']);
            Route::patch('{slug}/restore', [\App\Http\Controllers\Admin\FormController::class, 'restoreDeletedForm']);
        });

        // Support-desk lookup: candidate search (partial name/email/slug) and
        // the per-user slice of the audit trail. Read-only; the privileged
        // mutations stay on the routes above.
        Route::get(
            'search-users',
            [\App\Http\Controllers\Admin\UserLookupController::class, 'search']
        )->name('moderator.lookup.search');
        Route::get(
            'users/{user}/activity',
            [\App\Http\Controllers\Admin\UserLookupController::class, 'activity']
        )->name('moderator.lookup.activity');

        // Per-account feature flags. Read and write sit next to the lookup
        // endpoints because the panel that uses them lives on that tab.
        Route::get(
            'users/{user}/feature-flags',
            [\App\Http\Controllers\Admin\UserFeatureFlagController::class, 'index']
        )->name('moderator.feature-flags.index');
        Route::post(
            'users/{user}/feature-flags',
            [\App\Http\Controllers\Admin\UserFeatureFlagController::class, 'update']
        )->name('moderator.feature-flags.update')->middleware('entitlements.unfrozen');

        // "עין שנייה" for one account: the proposal-review allowlist for every
        // workspace it administers (not a flag: flags feed the entitlement seal).
        Route::get(
            'users/{user}/review-access',
            [\App\Http\Controllers\Admin\UserReviewAccessController::class, 'index']
        )->name('moderator.review-access.index');
        Route::post(
            'users/{user}/review-access',
            [\App\Http\Controllers\Admin\UserReviewAccessController::class, 'update']
        )->name('moderator.review-access.update');
    });

    // Formy backoffice — admin-only global lists and audit. Per-user
    // support actions remain under `/moderator/*` above (admins satisfy
    // both gates). Each controller declares its own `auth:api` + `admin`
    // middleware so it stays independently testable.
    // Replace the shared API throttle so backoffice polling has its own budget.
    // The download an admin's audited, five-minute link points at. A browser
    // following a link sends no bearer token, so the signature is the whole
    // guard - which is why it lives outside `admin/`, where every route
    // requires an admin session.
    Route::get(
        'ai-attachments/{completion}/{attachment}',
        [\App\Http\Controllers\Admin\Backoffice\AiAttachmentController::class, 'show']
    )
        ->middleware('signed.public')
        ->withoutMiddleware(['auth.multi'])
        ->name('ai-attachments.download');

    // The proof behind a discount request, reached only through the audited
    // five-minute link a moderator asks for. Same shape as the AI attachment
    // download above: the signature is the whole guard.
    Route::get(
        'discount-request-proofs/{discountRequest}',
        [\App\Http\Controllers\Admin\DiscountRequestReviewController::class, 'proof']
    )
        ->whereNumber('discountRequest')
        ->middleware('signed.public')
        ->withoutMiddleware(['auth.multi'])
        ->name('discount-request-proofs.download');

    Route::prefix('admin')->withoutMiddleware('throttle:formy.api')->middleware('throttle:formy.admin')->group(function () {
        Route::prefix('signing-service')->name('admin.signing-service.')
            ->middleware(['auth:api', 'evidence.operator', 'evidence.no-impersonation'])->group(function () {
                Route::get('status', [\App\Http\Controllers\Admin\SigningService\StatusController::class, '__invoke'])->name('status');

                Route::get('requests', [\App\Http\Controllers\Admin\SigningService\RequestController::class, 'index'])->name('requests.index');
                Route::get('requests/{id}', [\App\Http\Controllers\Admin\SigningService\RequestController::class, 'show'])->name('requests.show');
                Route::post('requests/{id}/retry', [\App\Http\Controllers\Admin\SigningService\RequestController::class, 'retry'])->name('requests.retry');

                Route::post('pause', [\App\Http\Controllers\Admin\SigningService\ControlController::class, 'pause'])->name('pause');
                Route::post('resume', [\App\Http\Controllers\Admin\SigningService\ControlController::class, 'resume'])->name('resume');

                Route::get('changes', [\App\Http\Controllers\Admin\SigningService\ChangeController::class, 'index'])->name('changes.index');
                Route::post('changes', [\App\Http\Controllers\Admin\SigningService\ChangeController::class, 'store'])->name('changes.store');
                Route::post('changes/{id}/approve', [\App\Http\Controllers\Admin\SigningService\ChangeController::class, 'approve'])->name('changes.approve');
                Route::post('changes/{id}/execute', [\App\Http\Controllers\Admin\SigningService\ChangeController::class, 'execute'])->name('changes.execute');
                Route::post('changes/{id}/cancel', [\App\Http\Controllers\Admin\SigningService\ChangeController::class, 'cancel'])->name('changes.cancel');

                Route::get('holds', [\App\Http\Controllers\Admin\SigningService\HoldController::class, 'index'])->name('holds.index');
                Route::post('holds', [\App\Http\Controllers\Admin\SigningService\HoldController::class, 'store'])->name('holds.store');

                Route::get('notices', [\App\Http\Controllers\Admin\SigningService\NoticeController::class, 'index'])->name('notices.index');
                Route::post('notices', [\App\Http\Controllers\Admin\SigningService\NoticeController::class, 'store'])->name('notices.store');
                Route::post('notices/{id}/clear', [\App\Http\Controllers\Admin\SigningService\NoticeController::class, 'clear'])->name('notices.clear');

                Route::get('incident-notice', [\App\Http\Controllers\Admin\SigningService\IncidentNoticeController::class, 'show'])->name('incident-notice.show');
                Route::post('incident-notice/mark-sent', [\App\Http\Controllers\Admin\SigningService\IncidentNoticeController::class, 'markSent'])->name('incident-notice.mark-sent');

                Route::get('audit', [\App\Http\Controllers\Admin\SigningService\AuditController::class, '__invoke'])->name('audit');

                Route::get('security-keys', [\App\Http\Controllers\Admin\SigningService\SecurityKeyController::class, 'index'])->name('security-keys.index');
                Route::post('security-keys/options', [\App\Http\Controllers\Admin\SigningService\SecurityKeyController::class, 'options'])->name('security-keys.options');
                Route::post('security-keys', [\App\Http\Controllers\Admin\SigningService\SecurityKeyController::class, 'store'])->name('security-keys.store');
                Route::delete('security-keys/{id}', [\App\Http\Controllers\Admin\SigningService\SecurityKeyController::class, 'destroy'])->name('security-keys.destroy');

                Route::post('step-up/options', [\App\Http\Controllers\Admin\SigningService\StepUpController::class, 'options'])->name('step-up.options');
                Route::post('step-up/verify', [\App\Http\Controllers\Admin\SigningService\StepUpController::class, 'verify'])->name('step-up.verify');
            });

        Route::get('users/{user}/journey', [\App\Http\Controllers\Admin\Backoffice\JourneyController::class, 'index'])
            ->name('admin.backoffice.users.journey');
        Route::get('users/{user}/journey/replay/{segment}', [\App\Http\Controllers\Admin\Backoffice\JourneyController::class, 'replay'])
            ->whereUuid('segment')->name('admin.backoffice.users.journey.replay');
        Route::get('users/{user}/pages', [\App\Http\Controllers\Admin\Backoffice\UserPageActivityController::class, 'index'])
            ->whereNumber('user')->name('admin.backoffice.users.pages');
        Route::get('overview', [\App\Http\Controllers\Admin\Backoffice\OverviewController::class, 'index'])
            ->name('admin.backoffice.overview');
        Route::get('analytics/summary', [\App\Http\Controllers\Admin\Backoffice\AnalyticsController::class, 'summary'])
            ->name('admin.backoffice.analytics.summary');
        Route::get('analytics/creator-activation', [\App\Http\Controllers\Admin\Backoffice\AnalyticsController::class, 'creatorActivation'])
            ->name('admin.backoffice.analytics.creator-activation');
        Route::get('analytics/creator-return', [\App\Http\Controllers\Admin\Backoffice\AnalyticsController::class, 'creatorReturn'])
            ->name('admin.backoffice.analytics.creator-return');
        Route::get('analytics/signup-refs', [\App\Http\Controllers\Admin\Backoffice\AnalyticsController::class, 'signupRefFunnel'])
            ->name('admin.backoffice.analytics.signup-refs');
        Route::get('analytics/partner-funnel', [\App\Http\Controllers\Admin\Backoffice\PartnerConnectionController::class, 'funnel'])
            ->name('admin.backoffice.analytics.partner-funnel');
        // The monthly partner commission statement (Admin → שותפים).
        Route::get('partners/statement', [\App\Http\Controllers\Admin\Backoffice\PartnerStatementController::class, 'show'])
            ->name('admin.backoffice.partners.statement');
        // Token usage and cost per AI operation, from the usage log.
        Route::get('analytics/ai-usage', [\App\Http\Controllers\Admin\Backoffice\AnalyticsController::class, 'aiUsage'])
            ->name('admin.backoffice.analytics.ai-usage');
        // The no-signup converter: its state, today's budget, and its off switch.
        Route::get('guest-ai', [\App\Http\Controllers\Admin\Backoffice\GuestAiController::class, 'show'])
            ->name('admin.backoffice.guest-ai.show');
        Route::post('guest-ai/pause', [\App\Http\Controllers\Admin\Backoffice\GuestAiController::class, 'pause'])
            ->name('admin.backoffice.guest-ai.pause');
        Route::post('guest-ai/resume', [\App\Http\Controllers\Admin\Backoffice\GuestAiController::class, 'resume'])
            ->name('admin.backoffice.guest-ai.resume');
        // Live "what happened since I last looked" feed for the users console.
        Route::get('activity-pulse', [\App\Http\Controllers\Admin\Backoffice\ActivityPulseController::class, 'index'])
            ->name('admin.backoffice.activity-pulse');
        Route::get('users', [\App\Http\Controllers\Admin\Backoffice\UserController::class, 'index'])
            ->name('admin.backoffice.users.index');
        Route::get('users/summary', [\App\Http\Controllers\Admin\Backoffice\UserController::class, 'summary'])
            ->name('admin.backoffice.users.summary');
        Route::get('users/{user}', [\App\Http\Controllers\Admin\Backoffice\UserController::class, 'show'])
            ->whereNumber('user')
            ->name('admin.backoffice.users.show');
        Route::patch('users/{user}/email-verification', [\App\Http\Controllers\Admin\Backoffice\UserController::class, 'verifyEmail'])
            ->name('admin.backoffice.users.email-verification.update');
        // Lifts the new-account email limit early for a reviewed account
        // (EmailRiskExemption). Admin-only and audited on every toggle.
        Route::put('users/{user}/email-risk-exemption', [\App\Http\Controllers\Admin\Backoffice\UserEmailRiskExemptionController::class, 'update'])
            ->whereNumber('user')
            ->name('admin.backoffice.users.email-risk-exemption.update');

        // Per-user email actions, driven from the users table's row menu. Each
        // one is scoped to a single named recipient — there is no bulk path
        // here on purpose, because the value of these messages is that somebody
        // looked at one person before sending one.
        Route::get('users/{user}/email-options', [\App\Http\Controllers\Admin\Backoffice\UserEmailActionController::class, 'options'])
            ->name('admin.backoffice.users.email-options');
        Route::get('users/{user}/email-journey', [\App\Http\Controllers\Admin\Backoffice\UserEmailActionController::class, 'journey'])
            ->name('admin.backoffice.users.email-journey');
        Route::post('users/{user}/email-preview', [\App\Http\Controllers\Admin\Backoffice\UserEmailActionController::class, 'preview'])
            ->name('admin.backoffice.users.email-preview');
        Route::post('users/{user}/send-email', [\App\Http\Controllers\Admin\Backoffice\UserEmailActionController::class, 'send'])
            ->name('admin.backoffice.users.send-email');
        Route::patch('users/{user}/email-recovery', [\App\Http\Controllers\Admin\Backoffice\UserEmailActionController::class, 'updateRecovery'])
            ->name('admin.backoffice.users.email-recovery.update');
        Route::get('subscriptions', [\App\Http\Controllers\Admin\Backoffice\SubscriptionController::class, 'index'])
            ->name('admin.backoffice.subscriptions.index');
        Route::get('partner-connections', [\App\Http\Controllers\Admin\Backoffice\PartnerConnectionController::class, 'index'])
            ->name('admin.backoffice.partner-connections.index');
        Route::get('partner-connections/{partnerConnection}', [\App\Http\Controllers\Admin\Backoffice\PartnerConnectionController::class, 'show'])
            ->whereNumber('partnerConnection')
            ->name('admin.backoffice.partner-connections.show');
        Route::get('workspaces', [\App\Http\Controllers\Admin\Backoffice\WorkspaceController::class, 'index'])
            ->name('admin.backoffice.workspaces.index');
        Route::get('workspaces/{workspace}', [\App\Http\Controllers\Admin\Backoffice\WorkspaceController::class, 'show'])
            ->whereNumber('workspace')
            ->name('admin.backoffice.workspaces.show');
        Route::get('forms', [\App\Http\Controllers\Admin\Backoffice\FormController::class, 'index'])
            ->name('admin.backoffice.forms.index');
        Route::get('forms/{slug}', [\App\Http\Controllers\Admin\Backoffice\FormController::class, 'show'])
            ->name('admin.backoffice.forms.show');
        Route::post('forms/{slug}/clone', [\App\Http\Controllers\Admin\Backoffice\FormController::class, 'clone'])
            ->name('admin.backoffice.forms.clone');
        Route::post('ai-completions/{completion}/attachments/{attachment}/link', [\App\Http\Controllers\Admin\Backoffice\AiAttachmentController::class, 'link'])
            ->name('admin.backoffice.ai-completions.attachments.link');
        Route::get('audit-logs', [\App\Http\Controllers\Admin\Backoffice\AuditLogController::class, 'index'])
            ->name('admin.backoffice.audit-logs.index');

        // Email console. `summary` is the dashboard poll; the log itself is
        // always windowed server-side, since `email_messages` is the fastest
        // growing table in the product.
        Route::get('emails/summary', [\App\Http\Controllers\Admin\Backoffice\EmailMessageController::class, 'summary'])
            ->name('admin.backoffice.emails.summary');
        // The reputation breaker. Literal segments, declared ahead of the
        // `{uuid}` route for the same reason `emails/summary` is.
        Route::get('emails/deliverability', [\App\Http\Controllers\Admin\Backoffice\EmailMessageController::class, 'deliverability'])
            ->name('admin.backoffice.emails.deliverability');
        Route::post('emails/deliverability/pause', [\App\Http\Controllers\Admin\Backoffice\EmailMessageController::class, 'pauseDeliverability'])
            ->name('admin.backoffice.emails.deliverability.pause');
        Route::post('emails/deliverability/resume', [\App\Http\Controllers\Admin\Backoffice\EmailMessageController::class, 'resumeDeliverability'])
            ->name('admin.backoffice.emails.deliverability.resume');
        Route::get('emails', [\App\Http\Controllers\Admin\Backoffice\EmailMessageController::class, 'index'])
            ->name('admin.backoffice.emails.index');
        // Declared after `summary` so the literal segment is never swallowed by
        // the wildcard, and constrained to a uuid so it cannot be in the first
        // place.
        Route::get('emails/{uuid}', [\App\Http\Controllers\Admin\Backoffice\EmailMessageController::class, 'show'])
            ->whereUuid('uuid')
            ->name('admin.backoffice.emails.show');
        Route::post('emails/{uuid}/resend', [\App\Http\Controllers\Admin\Backoffice\EmailMessageController::class, 'resend'])
            ->whereUuid('uuid')
            ->name('admin.backoffice.emails.resend');

        // Template editor. `options` and `preview` are literal segments declared
        // before the `{uuid}` routes for the same reason `emails/summary` is.
        Route::prefix('email-templates')->group(function () {
            $controller = \App\Http\Controllers\Admin\Backoffice\EmailTemplateController::class;

            Route::get('options', [$controller, 'options'])
                ->name('admin.backoffice.email-templates.options');
            Route::post('preview', [$controller, 'preview'])
                ->name('admin.backoffice.email-templates.preview');

            Route::get('/', [$controller, 'index'])
                ->name('admin.backoffice.email-templates.index');
            Route::post('/', [$controller, 'store'])
                ->name('admin.backoffice.email-templates.store');

            Route::prefix('{uuid}')->whereUuid('uuid')->group(function () use ($controller) {
                Route::get('/', [$controller, 'show'])
                    ->name('admin.backoffice.email-templates.show');
                Route::put('/', [$controller, 'update'])
                    ->name('admin.backoffice.email-templates.update');
                Route::delete('/', [$controller, 'destroy'])
                    ->name('admin.backoffice.email-templates.destroy');
                Route::patch('status', [$controller, 'updateStatus'])
                    ->name('admin.backoffice.email-templates.status');
                Route::post('test', [$controller, 'test'])
                    ->name('admin.backoffice.email-templates.test');
                Route::get('versions', [$controller, 'versions'])
                    ->name('admin.backoffice.email-templates.versions');
                Route::post('rollback', [$controller, 'rollback'])
                    ->name('admin.backoffice.email-templates.rollback');
            });
        });

        // Suppression list. `summary` and `resubscribe` are literal segments
        // ahead of `{id}` for the same reason `emails/summary` is.
        Route::prefix('email-suppressions')->group(function () {
            $controller = \App\Http\Controllers\Admin\Backoffice\EmailSuppressionController::class;

            Route::get('summary', [$controller, 'summary'])
                ->name('admin.backoffice.email-suppressions.summary');
            Route::post('resubscribe', [$controller, 'resubscribe'])
                ->name('admin.backoffice.email-suppressions.resubscribe');

            Route::get('/', [$controller, 'index'])
                ->name('admin.backoffice.email-suppressions.index');
            Route::post('/', [$controller, 'store'])
                ->name('admin.backoffice.email-suppressions.store');
            Route::delete('{id}', [$controller, 'destroy'])
                ->whereNumber('id')
                ->name('admin.backoffice.email-suppressions.destroy');
        });

        // Journeys. `summary`, `options` and the nested `runs` are literal
        // segments ahead of `{uuid}` for the same reason `emails/summary` is.
        Route::prefix('email-automations')->group(function () {
            $controller = \App\Http\Controllers\Admin\Backoffice\EmailAutomationController::class;

            Route::get('summary', [$controller, 'summary'])
                ->name('admin.backoffice.email-automations.summary');
            Route::get('options', [$controller, 'options'])
                ->name('admin.backoffice.email-automations.options');

            Route::get('/', [$controller, 'index'])
                ->name('admin.backoffice.email-automations.index');
            Route::post('/', [$controller, 'store'])
                ->name('admin.backoffice.email-automations.store');
            Route::get('{uuid}', [$controller, 'show'])
                ->name('admin.backoffice.email-automations.show');
            Route::put('{uuid}', [$controller, 'update'])
                ->name('admin.backoffice.email-automations.update');
            Route::delete('{uuid}', [$controller, 'destroy'])
                ->name('admin.backoffice.email-automations.destroy');
            Route::patch('{uuid}/status', [$controller, 'status'])
                ->name('admin.backoffice.email-automations.status');
            Route::post('{uuid}/restore-shipped', [$controller, 'restoreShipped'])
                ->name('admin.backoffice.email-automations.restore-shipped');
            Route::get('{uuid}/runs', [$controller, 'runs'])
                ->name('admin.backoffice.email-automations.runs');
            Route::post('{uuid}/runs/{runId}/retry', [$controller, 'retryRun'])
                ->whereNumber('runId')
                ->name('admin.backoffice.email-automations.runs.retry');
        });

        // Campaigns. `preview` is a literal segment ahead of `{uuid}` and is
        // deliberately a POST despite being a read: an audience filter is a
        // nested structure that does not survive a query string intact.
        Route::prefix('email-broadcasts')->group(function () {
            $controller = \App\Http\Controllers\Admin\Backoffice\EmailBroadcastController::class;

            Route::get('summary', [$controller, 'summary'])
                ->name('admin.backoffice.email-broadcasts.summary');
            Route::get('options', [$controller, 'options'])
                ->name('admin.backoffice.email-broadcasts.options');
            Route::post('preview', [$controller, 'preview'])
                ->name('admin.backoffice.email-broadcasts.preview');

            Route::get('/', [$controller, 'index'])
                ->name('admin.backoffice.email-broadcasts.index');
            Route::post('/', [$controller, 'store'])
                ->name('admin.backoffice.email-broadcasts.store');
            Route::get('{uuid}', [$controller, 'show'])
                ->name('admin.backoffice.email-broadcasts.show');
            Route::put('{uuid}', [$controller, 'update'])
                ->name('admin.backoffice.email-broadcasts.update');
            Route::delete('{uuid}', [$controller, 'destroy'])
                ->name('admin.backoffice.email-broadcasts.destroy');
            Route::post('{uuid}/transition', [$controller, 'transition'])
                ->name('admin.backoffice.email-broadcasts.transition');
            Route::post('{uuid}/review', [$controller, 'review'])
                ->name('admin.backoffice.email-broadcasts.review');
            Route::post('{uuid}/test', [$controller, 'test'])
                ->name('admin.backoffice.email-broadcasts.test');
            Route::get('{uuid}/recipients', [$controller, 'recipients'])
                ->name('admin.backoffice.email-broadcasts.recipients');
        });

        // Saved audiences, shared by the campaigns above.
        Route::prefix('email-segments')->group(function () {
            $controller = \App\Http\Controllers\Admin\Backoffice\EmailSegmentController::class;

            Route::get('/', [$controller, 'index'])
                ->name('admin.backoffice.email-segments.index');
            Route::post('/', [$controller, 'store'])
                ->name('admin.backoffice.email-segments.store');
            Route::get('{uuid}', [$controller, 'show'])
                ->name('admin.backoffice.email-segments.show');
            Route::put('{uuid}', [$controller, 'update'])
                ->name('admin.backoffice.email-segments.update');
            Route::delete('{uuid}', [$controller, 'destroy'])
                ->name('admin.backoffice.email-segments.destroy');
        });

        // The WhatsApp welcome: its switch and health strip, the rules that
        // pick each account's tutorial, test sends and the delivery log.
        // Literal segments only, so no wildcard can swallow another route.
        Route::prefix('whatsapp-welcome')->name('admin.backoffice.whatsapp-welcome.')->group(function () {
            $controller = \App\Http\Controllers\Admin\Backoffice\WhatsappWelcomeController::class;

            Route::get('settings', [$controller, 'settings'])->name('settings');
            Route::put('settings', [$controller, 'updateSettings'])->name('settings.update');
            Route::post('video-check', [$controller, 'checkVideo'])->name('video-check');
            Route::get('rules', [$controller, 'rules'])->name('rules.index');
            Route::post('rules', [$controller, 'storeRule'])->name('rules.store');
            Route::put('rules/{rule}', [$controller, 'updateRule'])->whereNumber('rule')->name('rules.update');
            Route::delete('rules/{rule}', [$controller, 'destroyRule'])->whereNumber('rule')->name('rules.destroy');
            Route::post('rules/{rule}/test', [$controller, 'testRule'])->whereNumber('rule')->name('rules.test');
            Route::get('sends', [$controller, 'sends'])->name('sends.index');
            Route::post('sends/{send}/retry', [$controller, 'retrySend'])->whereNumber('send')->name('sends.retry');
        });

        // Document Studio's power switch: its mode (fixed, off, auto,
        // always_on) and what runs now. Docs: docs/studio-power-runbook.md.
        Route::prefix('studio-power')->name('admin.backoffice.studio-power.')->group(function () {
            $controller = \App\Http\Controllers\Admin\Backoffice\StudioPowerController::class;

            Route::get('/', [$controller, 'show'])->name('show');
            Route::put('/', [$controller, 'update'])->name('update');
        });

        // What Formy spends with its vendors and when to top up (/admin/costs).
        // `summary` is the cheap poll behind the tab badge and the overview
        // banner. Docs: docs/admin-costs-runbook.md.
        Route::prefix('costs')->name('admin.backoffice.costs.')->group(function () {
            $controller = \App\Http\Controllers\Admin\Backoffice\CostController::class;

            Route::get('/', [$controller, 'index'])->name('index');
            Route::get('summary', [$controller, 'summary'])->name('summary');
            Route::post('refresh', [$controller, 'refresh'])->name('refresh');
            Route::put('providers/{provider}/settings', [$controller, 'updateSettings'])
                ->where('provider', '[a-z0-9_]{1,40}')->name('settings.update');
            Route::post('providers/{provider}/balance', [$controller, 'recordBalance'])
                ->where('provider', '[a-z0-9_]{1,40}')->name('balance.store');
        });

        // Moderation queue. Automated abuse detection files here instead of
        // blocking accounts on its own; `summary` is the cheap poll behind the
        // tab badge, and acknowledging is the only mutation the queue allows.
        Route::get('alerts', [\App\Http\Controllers\Admin\Backoffice\AlertController::class, 'index'])
            ->name('admin.backoffice.alerts.index');
        Route::get('alerts/summary', [\App\Http\Controllers\Admin\Backoffice\AlertController::class, 'summary'])
            ->name('admin.backoffice.alerts.summary');
        Route::post('alerts/acknowledge-all', [\App\Http\Controllers\Admin\Backoffice\AlertController::class, 'acknowledgeAll'])
            ->name('admin.backoffice.alerts.acknowledge-all');
        // Whether "needs review" spam verdicts raise an alert and email; off by default.
        Route::get('alerts/review-settings', [\App\Http\Controllers\Admin\Backoffice\AlertController::class, 'reviewSettings'])
            ->name('admin.backoffice.alerts.review-settings');
        Route::put('alerts/review-settings', [\App\Http\Controllers\Admin\Backoffice\AlertController::class, 'updateReviewSettings'])
            ->name('admin.backoffice.alerts.review-settings.update');
        Route::post('alerts/{alert}/acknowledge', [\App\Http\Controllers\Admin\Backoffice\AlertController::class, 'acknowledge'])
            ->whereNumber('alert')
            ->name('admin.backoffice.alerts.acknowledge');

        // A visitor's whole journey, oldest first. Separate from the list
        // because it is a different question with a different natural order.
        Route::get('audit-logs/sessions/{session}', [\App\Http\Controllers\Admin\Backoffice\AuditLogController::class, 'session'])
            ->name('admin.backoffice.audit-logs.session');
        Route::get('search', [\App\Http\Controllers\Admin\Backoffice\SearchController::class, 'index'])
            ->name('admin.backoffice.search');

        // Enterprise customers and their contracts (/admin/enterprise). A
        // customer is addressed by id or slug; money and destructive changes
        // need a security-key step-up (the controllers check it).
        Route::prefix('enterprise')->name('admin.backoffice.enterprise.')->group(function () {
            Route::get('customers', [\App\Http\Controllers\Admin\Backoffice\Enterprise\CustomerController::class, 'index'])->name('customers.index');
            Route::post('customers', [\App\Http\Controllers\Admin\Backoffice\Enterprise\CustomerController::class, 'store'])->name('customers.store');
            Route::get('customers/{customer}', [\App\Http\Controllers\Admin\Backoffice\Enterprise\CustomerController::class, 'show'])->name('customers.show');
            Route::patch('customers/{customer}', [\App\Http\Controllers\Admin\Backoffice\Enterprise\CustomerController::class, 'update'])->name('customers.update');
            Route::get('customers/{customer}/activity', [\App\Http\Controllers\Admin\Backoffice\Enterprise\CustomerController::class, 'activity'])->name('customers.activity');
            Route::get('customers/{customer}/responses', [\App\Http\Controllers\Admin\Backoffice\Enterprise\CustomerController::class, 'responses'])->name('customers.responses');

            Route::post('customers/{customer}/contracts', [\App\Http\Controllers\Admin\Backoffice\Enterprise\ContractController::class, 'store'])->name('contracts.store')->middleware('entitlements.unfrozen');
            Route::get('contracts/{contract}', [\App\Http\Controllers\Admin\Backoffice\Enterprise\ContractController::class, 'show'])->whereNumber('contract')->name('contracts.show');
            Route::patch('contracts/{contract}', [\App\Http\Controllers\Admin\Backoffice\Enterprise\ContractController::class, 'update'])->whereNumber('contract')->name('contracts.update')->middleware('entitlements.unfrozen');
            Route::post('contracts/{contract}/activate', [\App\Http\Controllers\Admin\Backoffice\Enterprise\ContractController::class, 'activate'])->whereNumber('contract')->name('contracts.activate')->middleware('entitlements.unfrozen');
            Route::post('contracts/{contract}/cancel', [\App\Http\Controllers\Admin\Backoffice\Enterprise\ContractController::class, 'cancel'])->whereNumber('contract')->name('contracts.cancel')->middleware('entitlements.unfrozen');
            Route::post('contracts/{contract}/renew', [\App\Http\Controllers\Admin\Backoffice\Enterprise\ContractController::class, 'renew'])->whereNumber('contract')->name('contracts.renew')->middleware('entitlements.unfrozen');
            Route::post('contracts/{contract}/documents', [\App\Http\Controllers\Admin\Backoffice\Enterprise\ContractController::class, 'uploadDocument'])->whereNumber('contract')->name('contracts.documents.store');
            Route::get('documents/{document}/download', [\App\Http\Controllers\Admin\Backoffice\Enterprise\ContractController::class, 'downloadDocument'])->whereNumber('document')->name('documents.download');

            Route::get('customers/{customer}/workspaces', [\App\Http\Controllers\Admin\Backoffice\Enterprise\WorkspaceLinkController::class, 'index'])->name('workspaces.index');
            Route::post('customers/{customer}/workspaces', [\App\Http\Controllers\Admin\Backoffice\Enterprise\WorkspaceLinkController::class, 'store'])->name('workspaces.store')->middleware('entitlements.unfrozen');
            Route::delete('customers/{customer}/workspaces/{link}', [\App\Http\Controllers\Admin\Backoffice\Enterprise\WorkspaceLinkController::class, 'destroy'])->whereNumber('link')->name('workspaces.destroy')->middleware('entitlements.unfrozen');

            Route::post('customers/{customer}/users', [\App\Http\Controllers\Admin\Backoffice\Enterprise\PeopleController::class, 'storeUser'])->name('users.store');
            Route::patch('customers/{customer}/users/{person}', [\App\Http\Controllers\Admin\Backoffice\Enterprise\PeopleController::class, 'updateUser'])->whereNumber('person')->name('users.update');
            Route::delete('customers/{customer}/users/{person}', [\App\Http\Controllers\Admin\Backoffice\Enterprise\PeopleController::class, 'destroyUser'])->whereNumber('person')->name('users.destroy');
            Route::post('customers/{customer}/contacts', [\App\Http\Controllers\Admin\Backoffice\Enterprise\PeopleController::class, 'storeContact'])->name('contacts.store');
            Route::patch('customers/{customer}/contacts/{contact}', [\App\Http\Controllers\Admin\Backoffice\Enterprise\PeopleController::class, 'updateContact'])->whereNumber('contact')->name('contacts.update');
            Route::delete('customers/{customer}/contacts/{contact}', [\App\Http\Controllers\Admin\Backoffice\Enterprise\PeopleController::class, 'destroyContact'])->whereNumber('contact')->name('contacts.destroy');
            Route::get('customers/{customer}/notes', [\App\Http\Controllers\Admin\Backoffice\Enterprise\PeopleController::class, 'notes'])->name('notes.index');
            Route::post('customers/{customer}/notes', [\App\Http\Controllers\Admin\Backoffice\Enterprise\PeopleController::class, 'storeNote'])->name('notes.store');
            Route::patch('customers/{customer}/notes/{note}', [\App\Http\Controllers\Admin\Backoffice\Enterprise\PeopleController::class, 'updateNote'])->whereNumber('note')->name('notes.update');
            Route::delete('customers/{customer}/notes/{note}', [\App\Http\Controllers\Admin\Backoffice\Enterprise\PeopleController::class, 'destroyNote'])->whereNumber('note')->name('notes.destroy');

            Route::get('contracts/{contract}/usage', [\App\Http\Controllers\Admin\Backoffice\Enterprise\UsageController::class, 'summary'])->whereNumber('contract')->name('usage.summary');
            Route::get('contracts/{contract}/usage/breakdown', [\App\Http\Controllers\Admin\Backoffice\Enterprise\UsageController::class, 'breakdown'])->whereNumber('contract')->name('usage.breakdown');
            Route::get('contracts/{contract}/ledger', [\App\Http\Controllers\Admin\Backoffice\Enterprise\UsageController::class, 'ledger'])->whereNumber('contract')->name('usage.ledger');
            Route::get('contracts/{contract}/ledger/export', [\App\Http\Controllers\Admin\Backoffice\Enterprise\UsageController::class, 'export'])->whereNumber('contract')->name('usage.export');
            Route::get('contracts/{contract}/grants', [\App\Http\Controllers\Admin\Backoffice\Enterprise\UsageController::class, 'grants'])->whereNumber('contract')->name('grants.index');
            Route::post('contracts/{contract}/grants', [\App\Http\Controllers\Admin\Backoffice\Enterprise\UsageController::class, 'storeGrant'])->whereNumber('contract')->name('grants.store');
            Route::post('contracts/{contract}/ai/pause', [\App\Http\Controllers\Admin\Backoffice\Enterprise\UsageController::class, 'pauseAi'])->whereNumber('contract')->name('ai.pause');
            Route::post('contracts/{contract}/ai/resume', [\App\Http\Controllers\Admin\Backoffice\Enterprise\UsageController::class, 'resumeAi'])->whereNumber('contract')->name('ai.resume');

            Route::get('contracts/{contract}/hours', [\App\Http\Controllers\Admin\Backoffice\Enterprise\HoursController::class, 'index'])->whereNumber('contract')->name('hours.index');
            Route::post('contracts/{contract}/hours', [\App\Http\Controllers\Admin\Backoffice\Enterprise\HoursController::class, 'store'])->whereNumber('contract')->name('hours.store');
            Route::get('contracts/{contract}/hours/export', [\App\Http\Controllers\Admin\Backoffice\Enterprise\HoursController::class, 'export'])->whereNumber('contract')->name('hours.export');
            Route::patch('hours/{entry}', [\App\Http\Controllers\Admin\Backoffice\Enterprise\HoursController::class, 'update'])->whereNumber('entry')->name('hours.update');
            Route::post('hours/{entry}/transition', [\App\Http\Controllers\Admin\Backoffice\Enterprise\HoursController::class, 'transition'])->whereNumber('entry')->name('hours.transition');
            Route::delete('hours/{entry}', [\App\Http\Controllers\Admin\Backoffice\Enterprise\HoursController::class, 'destroy'])->whereNumber('entry')->name('hours.destroy');

            Route::get('contracts/{contract}/alerts', [\App\Http\Controllers\Admin\Backoffice\Enterprise\AlertController::class, 'index'])->whereNumber('contract')->name('alerts.index');
            Route::post('contracts/{contract}/alerts/test', [\App\Http\Controllers\Admin\Backoffice\Enterprise\AlertController::class, 'test'])->whereNumber('contract')->name('alerts.test');
            Route::post('contracts/{contract}/alerts/evaluate', [\App\Http\Controllers\Admin\Backoffice\Enterprise\AlertController::class, 'evaluate'])->whereNumber('contract')->name('alerts.evaluate');
            Route::post('alerts/{alert}/resend', [\App\Http\Controllers\Admin\Backoffice\Enterprise\AlertController::class, 'resend'])->whereNumber('alert')->name('alerts.resend');
            Route::get('contracts/{contract}/profitability', [\App\Http\Controllers\Admin\Backoffice\Enterprise\AlertController::class, 'profitability'])->whereNumber('contract')->name('profitability');

            // The organisation's studio set-up: each workspace's profile, and the profile and house template copied to all of them.
            Route::get('customers/{customer}/studio/workspaces/{workspace}/profile', [\App\Http\Controllers\Admin\Backoffice\Enterprise\StudioSetupController::class, 'profile'])->whereNumber('workspace')->name('studio.profile.show');
            Route::put('customers/{customer}/studio/workspaces/{workspace}/profile', [\App\Http\Controllers\Admin\Backoffice\Enterprise\StudioSetupController::class, 'updateProfile'])->whereNumber('workspace')->name('studio.profile.update');
            Route::post('customers/{customer}/studio/profile/apply', [\App\Http\Controllers\Admin\Backoffice\Enterprise\StudioSetupController::class, 'applyProfile'])->name('studio.profile.apply');
            Route::get('customers/{customer}/studio/workspaces/{workspace}/templates', [\App\Http\Controllers\Admin\Backoffice\Enterprise\StudioSetupController::class, 'templates'])->whereNumber('workspace')->name('studio.templates.index');
            Route::post('customers/{customer}/studio/templates/copy', [\App\Http\Controllers\Admin\Backoffice\Enterprise\StudioSetupController::class, 'copyTemplate'])->name('studio.templates.copy');

            Route::get('contracts/{contract}/reports', [\App\Http\Controllers\Admin\Backoffice\Enterprise\ReportController::class, 'index'])->whereNumber('contract')->name('reports.index');
            Route::post('contracts/{contract}/reports', [\App\Http\Controllers\Admin\Backoffice\Enterprise\ReportController::class, 'store'])->whereNumber('contract')->name('reports.store');
            Route::post('reports/{report}/send', [\App\Http\Controllers\Admin\Backoffice\Enterprise\ReportController::class, 'send'])->whereNumber('report')->name('reports.send');
            Route::get('reports/{report}/download', [\App\Http\Controllers\Admin\Backoffice\Enterprise\ReportController::class, 'download'])->whereNumber('report')->name('reports.download');
        });
    });
});

Route::group(['middleware' => 'guest:api'], function () {
    Route::post('login', [LoginController::class, 'login'])->name('login');
    Route::post('register', [RegisterController::class, 'register']);

    Route::post('password/email', [ForgotPasswordController::class, 'sendResetLinkEmail'])
        ->middleware('throttle:password-reset');
    Route::post('password/reset', [ResetPasswordController::class, 'reset']);

    // OIDC email lookup endpoint (for login flow)
    Route::post('auth/oidc/options', [\App\Http\Controllers\Auth\SsoController::class, 'getOptionsForEmail'])->name('sso.options');

    // Two-factor authentication verification (public, but requires pending auth token)
    Route::post('/auth/two-factor/verify', [\App\Http\Controllers\Auth\TwoFactorVerificationController::class, 'verify'])->name('two-factor.verify');
});

// Email verification (soft gate). These intentionally live OUTSIDE the
// `guest:api` group: Formy logs users in immediately on registration, so the
// signed verification link is clicked while authenticated. Security is
// enforced by the temporary signed URL (verify) and per-route throttling
// (both), not by guest state.
Route::get('email/verify/{user}', [VerificationController::class, 'open'])->name('verification.open');
Route::post('email/verify/{user}', [VerificationController::class, 'verify'])->name('verification.verify');
Route::post('email/resend', [VerificationController::class, 'resend']);

Route::group(['prefix' => 'appsumo'], function () {
    Route::get('oauth/callback', [\App\Http\Controllers\Auth\AppSumoAuthController::class, 'handleCallback'])->name('appsumo.callback');
    Route::post('webhook', [\App\Http\Controllers\Webhook\AppSumoController::class, 'handle'])->name('appsumo.webhook');
});

/*
 * Free Pro offer acceptance (public - the unguessable token is the credential)
 */
Route::prefix('pro-offers')->name('pro-offers.')
    // The shape ProGrantOffer::generateToken() mints, as the other emailed-link
    // routes pin theirs: nothing else is an offer's token.
    ->where(['token' => '[A-Za-z0-9]{48}'])
    ->middleware('throttle:30,1,pro-offers:')->group(function () {
        Route::get('/{token}', [\App\Http\Controllers\ProGrantOfferController::class, 'show'])->name('show');
        Route::post('/{token}/accept', [\App\Http\Controllers\ProGrantOfferController::class, 'accept'])->name('accept')->middleware('entitlements.unfrozen');
    });

/*
 * Annual report (דוח שנתי) remote signing, the client's side (public - the
 * client has no account). The 48-character link token finds the request but
 * opens nothing: the document needs the access header a correct one-time code
 * or pre-agreed detail earns. Per-IP throttles; code requests and checks get
 * a tighter one of their own.
 */
Route::prefix('annual-report-signing/{token}')->name('annual-report-signing.')
    ->where(['token' => '[A-Za-z0-9]{48}'])
    ->middleware('throttle:' . (int) config('annual_report.throttle.per_ip_per_minute', 30) . ',1,annual-report-signing:')
    ->group(function () {
        $controller = \App\Http\Controllers\AnnualReport\AnnualReportSigningController::class;
        $verify = 'throttle:' . (int) config('annual_report.throttle.verify_per_ip_per_minute', 10) . ',1,annual-report-verify:';
        Route::get('/', [$controller, 'show'])->name('show');
        Route::post('/code', [$controller, 'requestCode'])->middleware($verify)->name('code');
        Route::post('/verify', [$controller, 'verify'])->middleware($verify)->name('verify');
        Route::get('/document', [$controller, 'document'])->name('document');
        Route::post('/read-confirmation', [$controller, 'confirmRead'])->name('read-confirmation');
        Route::post('/sign', [$controller, 'sign'])->name('sign');
        Route::get('/signed-pdf/status', [$controller, 'signedPdfStatus'])->name('signed-pdf.status');
        Route::get('/signed-pdf', [$controller, 'signedPdf'])->name('signed-pdf');
    });

// The original PDF of an annual report, behind a 15-minute signed link minted
// only for a verified signing session.
Route::get('annual-report-sources/{annualReport}', [\App\Http\Controllers\AnnualReport\AnnualReportSigningController::class, 'source'])
    ->whereUuid('annualReport')
    ->middleware(['signed.public', 'throttle:' . (int) config('annual_report.throttle.per_ip_per_minute', 30) . ',1,annual-report-source:'])
    ->name('annual-report-sources.show');

/*
 * Multi-signer approval round-trip (public - the signed token is the
 * credential). Participants have no account: they arrive from an email link,
 * act once, and the link is spent. Throttled per IP because this is an
 * unauthenticated endpoint that reveals document contents to whoever holds a
 * valid token.
 */
Route::prefix('signing')->name('signing.')->middleware('throttle:formy.signing.participant')->group(function () {
    Route::get('/{token}', [\App\Http\Controllers\Forms\ParticipantSigningController::class, 'show'])->name('show');
    Route::post('/{token}/submit', [\App\Http\Controllers\Forms\ParticipantSigningController::class, 'submit'])->name('submit');
    // Identity step-up, for steps the owner configured to demand one. The
    // address is taken from the participant row, never from the request body.
    Route::post('/{token}/verify/request', [\App\Http\Controllers\Forms\ParticipantSigningController::class, 'requestCode'])->name('verify.request');
    Route::post('/{token}/verify/confirm', [\App\Http\Controllers\Forms\ParticipantSigningController::class, 'confirmCode'])->name('verify.confirm');
});

/*
 * CashCow (קאש קאו) App Market.
 *
 * CashCow frames the settings page from its own admin, where Formy's cookies
 * are blocked, so the page has no Formy sign-in. It trades CashCow's
 * signed_request for a store session (header X-Formy-CashCow-Session) and
 * everything under `app/` acts for that one store. Stateless like the provider
 * callbacks above, with its own limiters instead of the browser API throttle.
 * See docs/cashcow-integration-runbook.md.
 */
Route::prefix('cashcow')->name('cashcow.')->withoutMiddleware([
    'throttle:formy.api',
    \App\Http\Middleware\EncryptCookies::class,
    \Illuminate\Session\Middleware\StartSession::class,
    \App\Http\Middleware\ImpersonationMiddleware::class,
    \App\Http\Middleware\CheckUserIsBlocked::class,
    \App\Http\Middleware\TrackUserActivity::class,
])->group(function () {
    Route::post('/app/sessions', [CashCowAppSessionController::class, 'store'])
        ->middleware('throttle:formy.cashcow.launch')
        ->name('app.sessions.store');

    Route::prefix('app')->name('app.')
        ->middleware([AuthenticateCashCowSession::class, 'throttle:formy.cashcow.app'])
        ->group(function () {
            Route::get('/state', [CashCowAppSessionController::class, 'show'])->name('state');
            Route::post('/link-requests', [CashCowAppLinkController::class, 'store'])->name('link-requests.store');
            Route::get('/link-requests/{linkRequest}', [CashCowAppLinkController::class, 'show'])
                ->whereNumber('linkRequest')->name('link-requests.show');
            Route::post('/link-requests/{linkRequest}/cancel', [CashCowAppLinkController::class, 'cancel'])
                ->whereNumber('linkRequest')->name('link-requests.cancel');
            Route::delete('/connection', [CashCowAppLinkController::class, 'destroy'])->name('connection.destroy');

            Route::get('/forms', [CashCowAppFormsController::class, 'index'])->name('forms.index');
            Route::get('/forms/{formId}/fields', [CashCowAppFormsController::class, 'fields'])
                ->whereNumber('formId')->name('forms.fields');
            Route::get('/catalog/products', [CashCowAppCatalogController::class, 'products'])->name('catalog.products');

            Route::get('/placements', [CashCowAppPlacementController::class, 'index'])->name('placements.index');
            Route::post('/placements', [CashCowAppPlacementController::class, 'store'])->name('placements.store');
            Route::post('/placements/preview', [CashCowAppPlacementController::class, 'preview'])->name('placements.preview');
            Route::put('/placements/{placement}', [CashCowAppPlacementController::class, 'update'])
                ->whereNumber('placement')->name('placements.update');
            Route::delete('/placements/{placement}', [CashCowAppPlacementController::class, 'destroy'])
                ->whereNumber('placement')->name('placements.destroy');

            Route::get('/automations', [CashCowAppAutomationController::class, 'index'])->name('automations.index');
            Route::post('/automations', [CashCowAppAutomationController::class, 'store'])->name('automations.store');
            Route::put('/automations/{automation}', [CashCowAppAutomationController::class, 'update'])
                ->whereNumber('automation')->name('automations.update');
            Route::delete('/automations/{automation}', [CashCowAppAutomationController::class, 'destroy'])
                ->whereNumber('automation')->name('automations.destroy');
            // Each sample is a real email to the merchant: a handful an hour is plenty.
            Route::post('/automations/{automation}/test', [CashCowAppAutomationController::class, 'test'])
                ->whereNumber('automation')->middleware('throttle:5,60,cashcow-automation-test:')->name('automations.test');
            Route::get('/orders/recent', [CashCowAppAutomationController::class, 'recentOrders'])->name('orders.recent');
            Route::post('/sms-attestation', [CashCowAppAutomationController::class, 'attest'])->name('sms-attestation.store');
            Route::delete('/sms-attestation', [CashCowAppAutomationController::class, 'withdrawAttestation'])->name('sms-attestation.destroy');

            Route::get('/activity', [CashCowAppActivityController::class, 'index'])->name('activity.index');
            Route::post('/activity/{dispatch}/retry', [CashCowAppActivityController::class, 'retry'])
                ->whereNumber('dispatch')->name('activity.retry');
        });

    // CashCow's AppMarket "payment completed" event, registered once for the
    // whole app. The secret path segment keeps scanners out; nothing in the
    // body is trusted beyond the order number (see CashCowEventController).
    Route::post('/events/{secret}/payment-completed', [CashCowEventController::class, 'paymentCompleted'])
        ->where('secret', '[A-Za-z0-9_-]{16,128}')
        ->middleware('throttle:formy.cashcow.events')
        ->name('events.payment-completed');

    // The storefront loader, from every visitor of every connected store.
    Route::get('/storefront/v1/config', [CashCowStorefrontController::class, 'show'])
        ->middleware('throttle:formy.cashcow.storefront')
        ->name('storefront.config');

    // The popup's first look at a link request, before anyone signs in.
    Route::get('/link-requests/{state}', [CashCowLinkApprovalController::class, 'show'])
        ->where('state', '[A-Za-z0-9]{48}')
        ->middleware('throttle:formy.cashcow.link')
        ->name('link-requests.show');
});

// Formy for Fireberry: component API, sign-in and popup approval.
require __DIR__ . '/fireberry.php';

/*
 * Personal fill links (public - the token is the credential). One form, sent
 * to one person, already holding what the sender knows; the recipient's page
 * trades the token for the form's slug and its opening values by POST, so no
 * answer ever sits in a URL. Throttled per IP like the signing links.
 */
Route::post('/fill/{token}/open', \App\Http\Controllers\Forms\FillLinkOpenController::class)
    ->where('token', '[A-Za-z0-9]{32}')
    ->middleware('throttle:formy.signing.participant')
    ->name('fill-links.open');

/*
 * The employee-onboarding portal (public - the token is the credential). A
 * hire's personal link opens their own file only: one case, or one item of it
 * for a fix request. Every route answers 404 for an unknown, expired or
 * revoked token, and for a workspace that no longer has the product.
 * Throttled per token and per IP (`employees.portal`), with misses counted
 * separately. Contract: docs/features/employee-onboarding.mdx.
 */
Route::prefix('employee-portal/{token}')->name('employee-portal.')
    ->where(['token' => '[A-Za-z0-9]{48}', 'item' => '[0-9]+', 'file' => '[\da-fA-F]{8}-[\da-fA-F]{4}-[\da-fA-F]{4}-[\da-fA-F]{4}-[\da-fA-F]{12}'])
    ->middleware('throttle:employees.portal')
    ->group(function () {
        $portal = \App\Http\Controllers\Employees\EmployeePortalController::class;
        $files = \App\Http\Controllers\Employees\EmployeePortalFileController::class;
        Route::get('/', [$portal, 'show'])->name('show');
        Route::get('/contract', [$portal, 'contract'])->name('contract');
        Route::post('/items/{item}/draft', [$portal, 'draft'])->name('items.draft');
        Route::post('/items/{item}/submit', [$portal, 'submit'])->name('items.submit');
        Route::post('/items/{item}/files', [$files, 'store'])->name('items.files.store');
        Route::post('/bundle', [$files, 'bundle'])->name('bundle.store');
        Route::get('/files/{file}', [$files, 'show'])->name('files.show');
        Route::delete('/files/{file}', [$files, 'destroy'])->name('files.destroy');
        Route::post('/bundle/{file}/confirm', [$files, 'confirmBundle'])->name('bundle.confirm');
    });

/*
 * Bulk fill invites (public - the signed token is the credential). A recipient
 * has no account: they arrive from an email link and resolve it to the form
 * they were asked to fill in. Throttled per IP for the same reason the signing
 * links are — it is unauthenticated and a valid token reveals who was asked.
 */
Route::prefix('bulk-invites')->name('bulk-invites.')->middleware('throttle:formy.signing.participant')->group(function () {
    Route::get('/{token}', [\App\Http\Controllers\BulkSend\BulkInviteController::class, 'show'])->name('show');
});

/*
 * OAuth routes (public - authentication handled in controller)
 *
 * Throttled per IP: nobody is authenticated yet, and each callback spends an
 * outbound token exchange with the provider before it can tell a real sign-in
 * from a replayed code.
 */
Route::prefix('oauth')->name('oauth.')->middleware('throttle:formy.oauth')->group(function () {
    Route::post('/connect/{provider}', [OAuthController::class, 'redirect'])->name('redirect');
    // Sign in with Apple's Return URL: Apple's page POSTs here cross-site
    // (response_mode=form_post), so it lives in this CSRF-free API group. It
    // only forwards to the front-end callback page; the sign-in itself, and any
    // account creation, still happens on oauth.callback below.
    Route::post('/apple/bridge', [OAuthController::class, 'appleBridge'])->name('apple.bridge');
    Route::post('/{provider}/callback', [OAuthController::class, 'callback'])->name('callback');
    Route::post('/widget-callback/{provider}', [OAuthController::class, 'handleWidgetCallback'])->name('widget.callback');
});

/*
 * OIDC SSO routes (public - authentication handled in controller)
 */
Route::prefix('auth')->name('sso.')->middleware('throttle:10,1,sso-auth:')->group(function () {
    Route::post('/{slug}/redirect', [\App\Http\Controllers\Auth\SsoController::class, 'redirect'])->name('redirect');
    Route::get('/{slug}/callback', [\App\Http\Controllers\Auth\SsoController::class, 'callback'])->name('callback');
});

/*
 * Public signed-document evidence verification (unauthenticated, throttled).
 * Anyone holding the reference printed on a completion certificate can confirm
 * the signed submission is still intact.
 */
Route::post('signature/verify', [\App\Http\Controllers\Forms\SignatureEvidenceVerificationController::class, 'verify'])
    ->name('signature.verify')
    ->middleware('throttle:formy.signature.verify');

/*
 * Public Forms related routes
 *
 * Formy: an annual report's form answers 404 on every public endpoint here;
 * it is reachable only through its signing link (SealAnnualReportForms).
 */
Route::prefix('forms')->name('forms.')->middleware(\App\Http\Middleware\SealAnnualReportForms::class)->group(function () {
    Route::middleware('protected-form')->group(function () {
        Route::get('{form}/view', [PublicFormController::class, 'view'])->name('view');
        Route::post('{form}/answer', [PublicFormController::class, 'answer'])->name('answer')->middleware(HandlePrecognitiveRequests::class);
        Route::post('{form}/upload-file', [\App\Http\Controllers\Content\FileUploadController::class, 'upload'])
            ->name('upload-file')->middleware('throttle:public-uploads');
        Route::post('{form}/signed-storage-url', [\App\Http\Controllers\Content\SignedStorageUrlController::class, 'store'])
            ->name('signed-storage-url')->middleware('throttle:public-uploads');
        Route::post('{form}/uploads/complete', [\App\Http\Controllers\Content\FileUploadController::class, 'complete'])
            ->name('uploads.complete')->middleware('throttle:public-uploads');
        Route::get('{form}/stripe-connect/get-account', [FormPaymentController::class, 'getAccount'])->name('stripe-connect.get-account')->middleware(HandlePrecognitiveRequests::class);
        Route::post('{form}/stripe-connect/payment-intent', [FormPaymentController::class, 'createIntent'])->name('stripe-connect.create-intent')->middleware(HandlePrecognitiveRequests::class);

        // Signer identity verification (email OTP) — gates a signature with a
        // verified email before it can be legally bound. Throttled per IP.
        Route::post('{form}/signer-verification/request', [\App\Http\Controllers\Forms\SignerVerificationController::class, 'requestCode'])
            ->name('signer-verification.request')
            ->middleware('throttle:formy.signer.verification');
        Route::post('{form}/signer-verification/confirm', [\App\Http\Controllers\Forms\SignerVerificationController::class, 'confirmCode'])
            ->name('signer-verification.confirm')
            ->middleware('throttle:formy.signer.verification');

        // Formy "שמירה והמשך אחר כך": the emailed link's token, traded by POST
        // for the saved draft, so no answer sits in a URL. Cancelling takes
        // the token, or the draft's own identifier from the device that saved
        // it (whoever holds that can already rewrite the draft).
        Route::post('{form}/resume', [\App\Http\Controllers\Forms\ResumeLinkController::class, 'open'])
            ->name('resume.open')->middleware('throttle:formy.forms.resume');
        Route::post('{form}/resume/revoke', [\App\Http\Controllers\Forms\ResumeLinkController::class, 'revoke'])
            ->name('resume.revoke')->middleware('throttle:formy.forms.resume');

        // Form content endpoints (user lists, relation lists etc.)
        Route::get(
            '{form}/users',
            [PublicFormController::class, 'listUsers']
        )->name('users.index');
    });

    // Formy payments: the payer's side of a payment, reached with the resume
    // token alone. Outside `protected-form` on purpose: the response was
    // already accepted, so paying for it survives the form being closed or
    // password-protected afterwards (RespondentPaymentController).
    Route::prefix('{form}/payments/{paymentToken}')->name('payments.')
        ->where(['paymentToken' => '[A-Za-z0-9_-]{16,128}'])
        ->group(function () {
            Route::get('/', [\App\Http\Controllers\Payments\RespondentPaymentController::class, 'show'])
                ->middleware('throttle:formy.payments.respondent')->name('show');
            Route::post('/checkout', [\App\Http\Controllers\Payments\RespondentPaymentController::class, 'checkout'])
                ->middleware('throttle:formy.payments.checkout')->name('checkout');
            Route::post('/verify', [\App\Http\Controllers\Payments\RespondentPaymentController::class, 'verify'])
                ->middleware('throttle:formy.payments.verify')->name('verify');
        });

    // File uploads
    Route::get('assets/{assetFileName}', [PublicFormController::class, 'showAsset'])->name('assets.show');

    // Get form and submit
    Route::get('{form}', [PublicFormController::class, 'show'])->name('show');
    Route::get('{form}/submissions/{submission_id}', [PublicFormController::class, 'fetchSubmission'])->name('fetchSubmission');

    // Current AI operations are authoring tools, not guest endpoints. Local
    // actor deployments opt in through resolve.actor; hosted deployments must
    // present JWT authentication. The guest converter has separate routes and
    // opaque completion capabilities (below) rather than weakening this boundary.
    Route::middleware(['resolve.actor', 'auth.multi'])->group(function () {
        // Numeric limiters need distinct prefixes so AI actions cannot spend
        // each other's budgets.
        Route::post('ai/generate', [\App\Http\Controllers\Forms\AiFormController::class, 'generateForm'])->middleware('throttle:4,1,ai-generate-form:')->name('ai.generate');
        // A full-resolution vision pass is the most expensive single AI call.
        Route::post('ai/read-document', [\App\Http\Controllers\Forms\AiFormController::class, 'readDocument'])->middleware('throttle:3,1,ai-read-document:')->name('ai.read-document');
        // Staging only: no model is called and nothing is charged, so the limit
        // here is about disk rather than spend. Twenty a minute covers picking
        // a tier's worth of files twice over after changing your mind.
        Route::post('ai/attachments', [\App\Http\Controllers\Forms\AiFormController::class, 'storeAttachment'])->middleware('throttle:20,1,ai-attachment:')->name('ai.attachments.store');
        // Declared before the completion binding so "usage" is not captured as
        // an id.
        Route::get('ai/usage', [\App\Http\Controllers\Forms\AiFormController::class, 'usage'])->name('ai.usage');
        Route::get('ai/{aiFormCompletion}', [\App\Http\Controllers\Forms\AiFormController::class, 'show'])->name('ai.show');
        Route::post('ai/generate-fields', [\App\Http\Controllers\Forms\AiFormController::class, 'generateFields'])->middleware('throttle:4,1,ai-generate-fields:')->name('ai.generate-fields');
        Route::post(
            '{form}/ai/notifications',
            [\App\Http\Controllers\Forms\AiFormNotificationController::class, 'store']
        )->name('ai.notifications.store');
        // What the form was generated from, so the editor's assistant can open
        // the conversation with the request that built it.
        Route::get('{form}/ai/origin', [\App\Http\Controllers\Forms\AiFormController::class, 'origin'])->name('ai.origin');
        Route::post('ai/generate-formula', [\App\Http\Controllers\Forms\AiFormController::class, 'generateFormula'])->middleware('throttle:10,1,ai-generate-formula:')->name('ai.generate-formula');
        Route::post('ai/chat', [\App\Http\Controllers\Forms\AiFormController::class, 'chat'])->middleware('throttle:10,1,ai-form-chat:')->name('ai.chat');
    });

    // The no-signup converter: a PDF or a photo becomes a form without an
    // account. Its own routes, outside the authoring group above, read with an
    // opaque capability rather than an identity - never an IP. Behind
    // GuestAiAvailability, so they answer 404 until the converter is opened.
    // `status` stays reachable to say whether it is.
    Route::get('ai-guest/status', [\App\Http\Controllers\Forms\GuestAiFormController::class, 'status'])->name('ai-guest.status');
    Route::middleware(\App\Http\Middleware\EnsureGuestAiAvailable::class)->group(function () {
        Route::post('ai-guest/generate', [\App\Http\Controllers\Forms\GuestAiFormController::class, 'generate'])
            ->middleware('throttle:formy.guest-ai.generate')->name('ai-guest.generate');
        Route::get('ai-guest/completion', [\App\Http\Controllers\Forms\GuestAiFormController::class, 'show'])
            ->middleware('throttle:formy.guest-ai.read')->name('ai-guest.show');
    });
    // The one guest route that needs an account: the result moves into it.
    Route::post('ai-guest/claim', [\App\Http\Controllers\Forms\GuestAiFormController::class, 'claim'])
        ->middleware(['resolve.actor', 'auth.multi', 'throttle:10,1,ai-guest-claim:'])->name('ai-guest.claim');
});

/**
 * Other public routes
 */
Route::prefix('content')->name('content.')->group(function () {
    Route::get('/feature-flags', [\App\Http\Controllers\Content\FeatureFlagsController::class, 'index'])->name('feature-flags');
    Route::get('changelog/entries', [\App\Http\Controllers\Content\ChangelogController::class, 'index'])->name('changelog.entries');
});

Route::get('/sitemap-urls', [\App\Http\Controllers\Content\SitemapController::class, 'index'])->name('sitemap.index');

// Fonts
Route::get('/fonts', [\App\Http\Controllers\Content\FontsController::class, 'index'])->name('fonts.index');

// Templates
Route::prefix('templates')->group(function () {
    Route::get('/', [TemplateController::class, 'index'])->name('templates.index');
    Route::post('/', [TemplateController::class, 'create'])->name('templates.create');
    Route::get('/{slug}', [TemplateController::class, 'show'])->name('templates.show');
    Route::put('/{id}', [TemplateController::class, 'update'])->name('templates.update');
    Route::delete('/{id}', [TemplateController::class, 'destroy'])->name('templates.destroy');
});

Route::post(
    '/paddle/webhook',
    [\App\Http\Controllers\Webhook\PaddleController::class, '__invoke']
)->name('cashier.webhook');

Route::post(
    '/vapor/signed-storage-url',
    [\App\Http\Controllers\Content\SignedStorageUrlController::class, 'store']
)->middleware('throttle:public-uploads')->name('vapor.signed-storage-url');
Route::post(
    '/upload-file',
    [\App\Http\Controllers\Content\FileUploadController::class, 'upload']
)->middleware('throttle:public-uploads')->name('upload-file');
Route::post('/uploads/complete', [\App\Http\Controllers\Content\FileUploadController::class, 'complete'])
    ->middleware('throttle:public-uploads')->name('uploads.complete');

/*
 * Public homepage sales contact form (Hebrew "צרו קשר" section).
 * Strict throttling protects the unauthenticated endpoint; the controller
 * additionally requires a configured recipient before accepting traffic.
 *
 * Each action and time window needs its own prefix: unprefixed numeric
 * limiters share one counter even when their routes and decay times differ.
 */
Route::post(
    '/sales/contact',
    [\App\Http\Controllers\SalesContactController::class, 'store']
)->middleware(['throttle:5,1,sales-contact-minute:', 'throttle:20,60,sales-contact-hour:'])
    ->name('sales.contact');

Route::post(
    '/support/contact',
    [\App\Http\Controllers\SupportContactController::class, 'store']
)->middleware(['throttle:5,1,support-contact-minute:', 'throttle:20,60,support-contact-hour:'])
    ->name('support.contact');

/*
 * Public "report offensive content" form (linked from every public form
 * footer via /report-content and from the site footer via /report-abuse).
 * Self-contained: emails the configured moderation recipient (or ADMIN_EMAILS
 * fallback) instead of embedding a hosted form. Strict throttling protects
 * the unauthenticated endpoint (prefixed for the same reason as above).
 */
Route::post(
    '/abuse-report',
    [\App\Http\Controllers\AbuseReportController::class, 'store']
)->middleware(['throttle:5,1,abuse-report-minute:', 'throttle:20,60,abuse-report-hour:'])
    ->name('abuse.report');

Route::get('local/temp/{path}', function (Request $request, string $path) {
    // Relative first: the host is not part of what this signature proves, and
    // binding it 401s genuine links behind a proxy. Absolute stays accepted so
    // links already handed out keep resolving.
    if (!$request->hasValidRelativeSignature() && !$request->hasValidSignature()) {
        abort(401);
    }

    return app(SafeFileResponseService::class)->serve($path, basename($path));
})->where('path', '(.*)')->name('local.temp');

Route::get('caddy/ask-certificate/{secret?}', [\App\Http\Controllers\CaddyController::class, 'ask'])
    ->name('caddy.ask')->middleware(\App\Http\Middleware\CaddyRequestMiddleware::class);

/*
 * Client-side audit beacon.
 *
 * Public on purpose: the SPA navigates without hitting the API, so page views
 * — including a guest's, which are the interesting ones — exist nowhere else.
 * The controller allowlists the event names and always attributes the row to
 * the real principal, so "public" here means "accepts guests", not "accepts
 * anything".
 *
 * This replaces the browser API throttle rather than stacking on it.
 * Telemetry must remain independent from product quotas.
 */
Route::post(
    '/audit/events',
    [\App\Http\Controllers\Audit\AuditTrackController::class, 'store']
)
    ->withoutMiddleware('throttle:formy.api')
    ->middleware('throttle:audit-tracking')
    ->name('audit.track');

/*
 * Unsubscribe.
 *
 * Public and signed, not authenticated. The reader is in a mail client months
 * after the send with no session, and Gmail's one-click control POSTs here
 * without any user interaction at all. An unsubscribe that asks for a login is
 * an unsubscribe that becomes a spam complaint, which costs the sending domain
 * that password resets also depend on.
 *
 * The signature covers the address, so the URL cannot be edited to unsubscribe
 * somebody else. `one-click` is separate from the visible link because RFC 8058
 * requires the POST to act with no confirmation step, while the link people
 * click should be able to offer a way back.
 */
Route::prefix('email')->name('email.')->middleware(['signed.canonical', 'throttle:60,1,email-subscriptions:'])->group(function () {
    $controller = \App\Http\Controllers\Email\UnsubscribeController::class;

    Route::get('unsubscribe', [$controller, 'show'])->name('unsubscribe');
    Route::post('unsubscribe', [$controller, 'oneClick'])->name('unsubscribe.one-click');
    Route::get('resubscribe', [$controller, 'resubscribe'])->name('resubscribe');

    /*
     * Notification settings.
     *
     * Same URI for reading and writing, which is what makes the signature
     * reusable: `signed` validates the URL, not the verb, so the page can load
     * its state and then save a change using the one link the footer gave the
     * reader. A second signed route would mean a second signature to carry
     * around, and a page that cannot save what it just displayed.
     *
     * Kept inside this group deliberately. A preferences page that asks for a
     * login is one the reader abandons, and what they reach for instead is the
     * spam button.
     */
    $preferences = \App\Http\Controllers\Email\EmailPreferencesController::class;

    Route::get('preferences', [$preferences, 'show'])->name('preferences');
    Route::post('preferences', [$preferences, 'update'])->name('preferences.update');
});

/*
 * The same settings, for somebody already signed in.
 *
 * Unsigned, because a session proves more than a signature does. Without this
 * the in-product route to the page would have to mint a signed link for the
 * user's own address, which is a link that then sits in their browser history
 * granting access to anyone who finds it.
 */
Route::prefix('email')->name('email.')->middleware(['auth:api'])->group(function () {
    $preferences = \App\Http\Controllers\Email\EmailPreferencesController::class;

    Route::get('my-preferences', [$preferences, 'show'])->name('my-preferences');
    Route::post('my-preferences', [$preferences, 'update'])->name('my-preferences.update');
});
