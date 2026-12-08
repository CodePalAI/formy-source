<?php

namespace App\Http\Resources;

use App\Models\User;
use App\Models\Workspace;
use App\Service\Auth\CurrentActor;
use App\Service\BillingHelper;
use App\Service\Forms\FormBrand;
use App\Service\Plans\PlanPolicy;
use App\Service\Storage\WorkspaceStorageService;
use App\Service\UserHelper;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use LogicException;

class WorkspaceResource extends JsonResource
{
    public static $wrap = null;
    private const STORAGE_PROJECTION = 'formy.workspace_storage.committed_projection';

    protected static function newCollection($resource)
    {
        return new class ($resource, static::class) extends AnonymousResourceCollection {
            public function toArray(Request $request)
            {
                WorkspaceResource::primeStorageUsage($request, $this->collection);

                return parent::toArray($request);
            }
        };
    }

    /** Presentation snapshot for this request only; never quota or authorization state. */
    public static function primeStorageUsage(Request $request, iterable $resources): void
    {
        $memo = self::storageProjection($request);
        $ids = [];
        foreach ($resources as $resource) {
            if ($resource instanceof self && !$resource->restrictForGuest
                && $resource->resource instanceof Workspace && $resource->resource->exists
                && !array_key_exists($resource->resource->id, $memo)) {
                $ids[] = $resource->resource->id;
            }
        }
        $request->attributes->set(self::STORAGE_PROJECTION, $memo + WorkspaceStorageService::managedCommittedBytesFor($ids));
    }

    private static function storageProjection(Request $request): array
    {
        $memo = $request->attributes->get(self::STORAGE_PROJECTION, []);
        if (!is_array($memo)) {
            throw new LogicException('Invalid request-local storage projection.');
        }

        return $memo;
    }

    /**
     * When true, only expose minimal public fields (for guests/non-members).
     */
    private bool $restrictForGuest = false;

    /**
     * Enable guest-restricted output for this resource instance.
     */
    public function restrictForGuest(): self
    {
        $this->restrictForGuest = true;

        return $this;
    }

    /**
     * Transform the resource into an array.
     *
     * @param  \Illuminate\Http\Request  $request
     * @return array
     */
    public function toArray($request)
    {
        if ($this->restrictForGuest) {
            // Minimal public shape: include settings with custom code for form rendering
            $settings = $this->settings ?? [];
            // custom_code / custom_css are Pro+ entitlements; gate each per
            // feature so a Lite/Basic workspace never leaks them to the public
            // form renderer.
            $publicSettings = [];
            if ($this->hasFeature('custom_code')) {
                $publicSettings['custom_code'] = $settings['custom_code'] ?? null;
            }
            if ($this->hasFeature('custom_css')) {
                $publicSettings['custom_css'] = $settings['custom_css'] ?? null;
            }
            return [
                'id' => $this->resource->id,
                'max_file_size' => $this->resource->max_file_size / 1000000,
                'settings' => $publicSettings,
            ];
        }

        $currentUser = app(CurrentActor::class)->user();
        if (!$currentUser instanceof User) {
            $requestUser = $request->user();
            $currentUser = $requestUser instanceof User ? $requestUser : null;
        }

        $isAdmin = $this->isAdminUser($currentUser);
        $signedSubmissionLimit = $this->resource->signed_submissions_limit;
        self::primeStorageUsage($request, [$this]);
        $managedBytes = $this->resource->exists ? self::storageProjection($request)[$this->resource->id] : 0;
        $features = \App\Service\Plans\PlanPolicy::workspaceFeatures($this->resource);

        $data = array_merge(parent::toArray($request), [
            'max_file_size' => $this->max_file_size / 1000000,
            'is_readonly' => $this->isReadonlyUser($currentUser),
            'is_admin' => $isAdmin,
            'users_count' => $this->users_count,
            'plan_tier' => $this->plan_tier,
            'plan_billing_interval' => PlanPolicy::billingPeriodMonths($this->resource) === 12
                ? 'yearly'
                : 'monthly',
            'features' => $features,
            // The brand this workspace's forms inherit right now: the stored
            // `settings.brand`, cleaned, or null while the plan does not
            // include it (the editor previews forms through this).
            'brand' => ($features['remove_branding'] ?? false) ? FormBrand::storedBrand($this->resource) : null,
            // Features the plan includes that a signature-form trial holds
            // back until someone pays. `features` already reports them off;
            // this lets a lock say "after the trial" instead of naming a
            // lower plan than the one the workspace is visibly on.
            'plan_trial_withheld_features' => PlanPolicy::trialWithheldFeatures($this->resource, $features),
            'limits' => \App\Service\Plans\PlanPolicy::workspaceLimits($this->resource),
            // The plan features this workspace holds *only* because of an
            // account override. `features` above already includes them, so
            // nothing needs this to decide entitlement — it exists for the one
            // question the feature map cannot answer: was this granted by
            // exception? That matters where a capability is switched off at
            // the *deployment* level, because there the client's global flag
            // payload says "this install does not have it" and the feature map
            // alone cannot distinguish a legitimately entitled workspace on a
            // kill-switched install from one holding an exception.
            // Integration visibility is the caller.
            'overridden_features' => \App\Service\FeatureFlags\FeatureFlags::planFeaturesForWorkspace($this->resource),
            'storage_used_bytes' => (int) ($this->storage_used_bytes ?? 0) + $managedBytes,
            // Admin-only, and deliberately not gated on Morning being available:
            // it is what lets the settings tab — and therefore revocation —
            // survive the kill switch and a lapsed plan.
            'has_morning_connections' => $isAdmin && $this->resource->hasMorningConnections(),
            // Admin-only and outside the CashCow kill switch, like Morning's: the
            // settings tab is where a workspace disconnects its stores.
            'has_cashcow_stores' => $isAdmin && $this->resource->hasCashCowStores(),
            // All three of `MorningAvailability`'s conditions in one answer.
            // The client used to mirror two of them from feature flags, which
            // left every workspace outside `MORNING_WORKSPACE_ALLOWLIST` with a
            // live connect button that 404s: the allowlist is per-workspace and
            // has no install-wide flag to mirror.
            'morning_available' => $isAdmin
                && \App\Service\Morning\MorningAvailability::isAvailable($this->resource),
            // Stored connections remain readable after downgrade; their list
            // cannot signal whether pricing, rather than pilot access, helps.
            'morning_plan_required' => $isAdmin
                && \App\Service\Morning\MorningAvailability::requiresPlanUpgrade($this->resource),
            // Payments in forms: `off`, `plan_required` or `available`, for
            // every member, because editors (not only admins) add the payment
            // step. One server answer for the kill switch, the staff allowlist,
            // the customer launch switch and the plan.
            'payments_state' => \App\Service\Payments\PaymentsAvailability::stateFor($this->resource),
            // Admin-only and outside the kill switch, like Morning's: the
            // settings tab is where stored Cardcom credentials are removed.
            'has_payment_connections' => $isAdmin && $this->resource->hasPaymentConnections(),
            // Cardcom's public test terminal is for Formy staff only.
            'can_use_payment_test_terminal' => $isAdmin
                && \App\Service\Payments\PaymentsAvailability::canUseTestTerminal($currentUser),
            'signed_submissions_used' => $signedSubmissionLimit === null
                ? 0
                : $this->resource->signed_submissions_used,
            'signed_submissions_limit' => $signedSubmissionLimit,
            ...$this->signedAllowanceContext($signedSubmissionLimit, $currentUser),
            // Protected evidence is dormant unless the service is enabled and
            // this workspace is enrolled; editors hide every related control
            // (profile selector, custom-code notices, save confirmations) otherwise.
            'protected_signing_offered' => \App\Services\Evidence\Admission\ProfileAdmission::offeredTo($this->resource),
        ]);

        if ($isAdmin) {
            $data['account_seat_usage'] = $this->accountSeatUsage($request);
        }

        // Only on a workspace an enterprise contract covers, so every other
        // workspace's payload stays exactly as it was. The meters themselves
        // come from `/workspaces/{id}/enterprise/usage`: they move with every
        // AI request and do not belong in a cached workspace list.
        $enterprise = $this->enterpriseContext($currentUser);
        if ($enterprise !== null) {
            $data['enterprise'] = $enterprise;
        }

        if (!$isAdmin && isset($data['settings'])) {
            unset($data['settings']['email_settings']);
        }

        return $data;
    }

    /**
     * The contract covering this workspace, in brief.
     *
     * @return array<string, mixed>|null
     */
    private function enterpriseContext(?User $currentUser): ?array
    {
        if (!$this->resource->exists) {
            return null;
        }

        $contracts = app(\App\Service\Enterprise\EnterpriseContracts::class);
        $contract = $contracts->contractForWorkspace($this->resource);
        if ($contract === null || !$contract->allowsExportAt()) {
            return null;
        }

        return [
            'customer_name' => $contract->customer?->name,
            'phase' => $contract->phase(),
            'ends_at' => $contract->ends_at?->toIso8601String(),
            'is_customer_admin' => $currentUser !== null
                && $contracts->isCustomerAdmin($currentUser, (int) $contract->enterprise_customer_id),
            'channels' => $this->contractChannels(),
        ];
    }

    /**
     * Whether SMS and WhatsApp can reach a phone from this workspace. The
     * deployment's flags answer for the installation; a contract can admit
     * its workspaces past the pilot list, which only this answer reflects.
     *
     * @return array{sms: bool, whatsapp: bool}
     */
    private function contractChannels(): array
    {
        $channels = ['sms' => false, 'whatsapp' => false];
        try {
            $dispatcher = \App\Services\Messaging\MessageDispatcher::make();
            foreach (array_keys($channels) as $channel) {
                $channels[$channel] = $dispatcher->canDeliver($channel, (int) $this->resource->id);
            }
        } catch (\Throwable) {
            // A provider that cannot be built delivers nothing.
        }

        return $channels;
    }

    /**
     * When the signed-document allowance resets, how it is counted, and
     * whether the signed-in user is the account it belongs to. Only the quota
     * owner's purchase raises a pooled allowance: anyone else buying from an
     * allowance notice would start a second subscription beside it. Absent for
     * an unmetered workspace, where none of it means anything.
     */
    private function signedAllowanceContext(?int $limit, ?User $currentUser): array
    {
        if ($limit === null) {
            return [];
        }

        $owner = PlanPolicy::quotaOwner($this->resource);
        $shown = PlanPolicy::signedSubmissionsShownWindow($this->resource);

        return [
            'signed_submissions_window' => PlanPolicy::signedSubmissionsWindow($this->resource),
            'signed_submissions_resets_at' => $shown['resets_at']?->toIso8601String(),
            'signed_submissions_trial' => PlanPolicy::signedSubmissionsTrialPayload($shown['trial']),
            'is_quota_owner' => $currentUser !== null && $owner !== null && (int) $owner->id === (int) $currentUser->id,
        ];
    }

    private function accountSeatUsage(Request $request): ?array
    {
        if (!pricing_enabled()) {
            return null;
        }

        // Use the seat-sync job's billing owner and product, not the inviter
        // or the highest-tier admin who supplies the workspace's features.
        $owner = $this->resource->billingOwners()->first();
        $subscription = $owner?->activeDefaultSubscription();
        $planItem = $subscription ? BillingHelper::planItem($subscription) : null;
        if (!$planItem) {
            return null;
        }

        // A workspace list can contain the same billing account many times.
        // Recount it once per request, never across membership-changing requests.
        $memoKey = 'billing.account_seat_usage.' . $owner->id . '.' . $planItem->id;
        if ($request->attributes->has($memoKey)) {
            return $request->attributes->get($memoKey);
        }

        $productId = $planItem->product_id;
        $legacy = $productId !== null && $productId === BillingHelper::getProductId('legacy_default');

        $usage = [
            'used' => (new UserHelper($owner))->getActiveMembersCount(),
            'included' => $legacy
                ? 1
                : PlanPolicy::includedSeatsForTier(BillingHelper::tierForProductId($productId)),
        ];
        $request->attributes->set($memoKey, $usage);

        return $usage;
    }
}
