<?php

namespace App\Service\Marketing;

use App\Jobs\Marketing\SendMetaConversion;
use App\Models\Forms\Form;
use App\Models\User;
use App\Service\BillingHelper;
use App\Service\Partners\PartnerDiscounts;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;
use Money\Currencies\ISOCurrencies;
use Money\Currency;

class MetaConversions
{
    public const MARKETING_CONSENT_HEADER = 'x-formy-marketing-consent';

    public const COMPLETE_REGISTRATION = 'CompleteRegistration';
    public const ACTIVATED_ACCOUNT = 'ActivatedAccount';
    public const LEAD = 'Lead';
    public const INITIATE_CHECKOUT = 'InitiateCheckout';
    public const PURCHASE = 'Purchase';
    public const START_TRIAL = 'StartTrial';

    public static function registrationEventId(int|string $userId): string
    {
        return 'registration:' . $userId;
    }

    public static function activationEventId(int|string $userId): string
    {
        return 'activation:' . $userId;
    }

    public static function leadEventId(string $id): string
    {
        return 'lead:' . $id;
    }

    public static function checkoutEventId(string $id): string
    {
        return 'checkout:' . $id;
    }

    public static function purchaseEventId(string $transactionId): string
    {
        return 'purchase:' . $transactionId;
    }

    public static function startTrialEventId(string $transactionId): string
    {
        return 'start-trial:' . $transactionId;
    }

    public static function planValue(string $planFamily, string $interval, ?int $discountPercent = null): ?float
    {
        $monthlyEquivalent = config("plans.tiers.{$planFamily}.price.{$interval}");
        if (!is_numeric($monthlyEquivalent)) {
            return null;
        }

        $value = (float) $monthlyEquivalent;
        $value = $interval === 'yearly' ? $value * 12 : $value;

        // An approved nonprofit or student checks out at a discount; reporting
        // the list price would overstate what the checkout is worth.
        if ($discountPercent !== null && $discountPercent > 0 && $discountPercent < 100) {
            $value = round($value * (100 - $discountPercent) / 100, 2);
        }

        return $value;
    }

    public function recordRegistration(User $user): string
    {
        $eventId = self::registrationEventId($user->getKey());
        if (data_get($user->meta, 'marketing_consent') !== true) {
            return $eventId;
        }

        $this->dispatch(
            self::COMPLETE_REGISTRATION,
            $eventId,
            $this->timestamp($user->created_at),
            $this->sourceUrl($user->first_landing_page, '/register'),
            $this->userDataForUser($user),
            [
                'content_name' => 'Formy account',
                'status' => 'registered',
                'registration_method' => data_get($user->meta, 'signup_provider', 'credentials'),
            ],
        );

        return $eventId;
    }

    /**
     * Report the account as activated when this form is the first one its
     * creator actually authored (a real edit or a publish), never for a draft
     * the editor kept by itself. Claimed once per user, so the conversion can
     * be reported from whichever save gets there first and nowhere else.
     *
     * Returns the event id when this call claimed it (the browser pixel uses
     * the same id to deduplicate), null otherwise.
     */
    public function recordFirstForm(Form $form, ?Request $request = null): ?string
    {
        // Runs after the save has committed: a failure here must never turn
        // a saved form into an error response (the editor would retry it).
        try {
            return $this->claimFirstForm($form, $request);
        } catch (\Throwable $e) {
            report($e);

            return $form->activationEventId;
        }
    }

    private function claimFirstForm(Form $form, ?Request $request): ?string
    {
        $userId = $form->creator_id;
        $authoredAt = $form->authoredTime();
        if (!$userId || $authoredAt === null) {
            return null;
        }
        // Only the creator's own save (create, edit or copy) reports their
        // activation: a collaborator's consent never covers the creator's data.
        if (Form::actingUserId() !== (int) $userId) {
            return null;
        }

        $claimed = User::query()
            ->whereKey($userId)
            ->whereNull('activation_event_recorded_at')
            ->update(['activation_event_recorded_at' => now()]);
        if ($claimed !== 1) {
            return null;
        }

        $user = User::find($userId);
        $eventId = self::activationEventId($userId);
        $form->activationEventId = $eventId;
        if (!$user || !$this->requestAllowsMarketing($request)) {
            return $eventId;
        }

        $this->dispatch(
            self::ACTIVATED_ACCOUNT,
            $eventId,
            $this->timestamp($authoredAt),
            $this->sourceUrl('/forms/create'),
            $this->userDataForUser($user),
            [
                'content_name' => 'First form created',
                'status' => 'activated',
            ],
        );

        return $eventId;
    }

    public function recordLead(array $contact, Request $request, array $acquisition, string $eventId): string
    {
        if (!$this->requestAllowsMarketing($request)) {
            return $eventId;
        }

        $referer = $request->headers->get('referer');
        $refererParts = parse_url((string) $referer);
        $frontParts = parse_url($this->sourceUrl('/'));
        $scheme = strtolower($frontParts['scheme'] ?? '');
        $defaultPort = $scheme === 'https' ? 443 : 80;
        $sameOrigin = in_array($scheme, ['http', 'https'], true)
            && strtolower($refererParts['scheme'] ?? '') === $scheme
            && strtolower($refererParts['host'] ?? '') === strtolower($frontParts['host'] ?? '')
            && ($refererParts['port'] ?? $defaultPort) === ($frontParts['port'] ?? $defaultPort);

        // Current event source, not first-touch attribution. Only these public
        // commercial paths may survive normalization into the advertising event.
        $source = $sameOrigin
            ? app(\App\Service\Acquisition\AcquisitionAttributionService::class)->normalize(['landing_page' => $referer])
            : [];
        $sourcePath = $source['first_landing_page'] ?? null;

        $this->dispatch(
            self::LEAD,
            $eventId,
            time(),
            $this->sourceUrl(in_array($sourcePath, ['/', '/pricing'], true) ? $sourcePath : '/#contact'),
            $this->userData(
                email: $contact['email'] ?? null,
                phone: $contact['phone'] ?? null,
                name: $contact['name'] ?? null,
                externalId: null,
                ip: $request->ip(),
                userAgent: $request->userAgent(),
                acquisition: $this->requestAcquisition($request, $acquisition),
            ),
            [
                'content_name' => 'Unlimited sales inquiry',
                'content_category' => 'sales',
                'status' => 'submitted_inquiry',
            ],
        );

        return $eventId;
    }

    public function recordInitiateCheckout(
        User $user,
        Request $request,
        string $planFamily,
        string $interval,
        string $eventId,
        string $sourceSurface,
        string $gate,
        ?int $discountPercent = null,
    ): string {
        if (!$this->requestAllowsMarketing($request)) {
            return $eventId;
        }

        $this->dispatch(
            self::INITIATE_CHECKOUT,
            $eventId,
            time(),
            $this->sourceUrl($request->headers->get('referer'), '/pricing'),
            $this->userDataForUser($user, $request),
            array_filter([
                'content_name' => ucfirst($planFamily) . ' subscription',
                'content_category' => 'subscription',
                'content_ids' => [$planFamily],
                'currency' => strtoupper((string) config('plans.currency', 'ILS')),
                'value' => self::planValue($planFamily, $interval, $discountPercent),
                'plan_family' => $planFamily,
                'billing_interval' => $interval,
                'source_surface' => $sourceSurface,
                'gate' => $gate,
            ], fn ($value) => $value !== null && $value !== ''),
        );

        return $eventId;
    }

    /**
     * Whether a completed transaction was a purchase made at checkout, rather
     * than a renewal or an adjustment that happens to carry the same custom
     * data. Paddle.js checkouts are `web`. The checkouts Formy creates
     * through the API, an approved nonprofit's or student's discounted one and
     * a partner's member-discount one, are `api` and say so in their custom
     * data.
     */
    public static function isCheckoutOrigin(array $data, array $customData): bool
    {
        $origin = strtolower((string) ($data['origin'] ?? ''));
        if ($origin === 'web') {
            return true;
        }

        return $origin === 'api'
            && ($customData['app'] ?? null) === 'formy'
            && (in_array($customData['eligibility_discount'] ?? null, ['nonprofit', 'student'], true)
                || PartnerDiscounts::isPartnerRef($customData['partner_discount'] ?? null));
    }

    public function recordPurchase(User $user, object $transaction, array $payload): ?string
    {
        $data = is_array($payload['data'] ?? null) ? $payload['data'] : [];
        $customData = is_array($data['custom_data'] ?? null) ? $data['custom_data'] : [];
        if (($customData['marketing_consent'] ?? null) !== 'granted') {
            return null;
        }
        if (!self::isCheckoutOrigin($data, $customData)) {
            return null;
        }

        $itemPlanFamily = $this->resolvePlanFamily(is_array($data['items'] ?? null) ? $data['items'] : []);
        $isFormy = strtolower((string) ($customData['app'] ?? '')) === 'formy'
            || $itemPlanFamily !== null;
        if (!$isFormy) {
            return null;
        }
        $planFamily = in_array($customData['plan_family'] ?? null, ['lite', 'basic', 'pro'], true)
            ? $customData['plan_family']
            : $itemPlanFamily;

        // A free-trial checkout completes with nothing captured, so it is not
        // a Purchase; it is a trial that started, which is the signal worth
        // optimising for until the first charge.
        if ($this->startsTrial($data, $customData)) {
            return $this->recordTrialStart($user, $transaction, $payload, $planFamily, $customData);
        }

        $evidence = app(PaddlePurchaseEvidence::class)->classify($user, $transaction, $payload);
        if ($evidence['status'] !== 'available') {
            Log::info('Meta Purchase withheld: gross capture evidence unavailable', [
                'evidence_contract' => PaddlePurchaseEvidence::VERSION,
                'reason' => $evidence['reason'],
            ]);

            return null;
        }

        $transactionId = $transaction->paddle_id;
        $currency = $evidence['currency'];
        $eventId = self::purchaseEventId($transactionId);
        $this->dispatch(
            self::PURCHASE,
            $eventId,
            $evidence['captured_at'],
            $this->sourceUrl('/subscriptions/success'),
            $this->userDataForUser($user),
            array_filter([
                'content_name' => $planFamily ? ucfirst($planFamily) . ' subscription' : 'Formy subscription',
                'content_category' => 'subscription',
                'content_ids' => $planFamily ? [$planFamily] : null,
                'currency' => $currency,
                'value' => $this->majorAmount($evidence['gross_captured_minor_units'], $currency),
                'value_basis' => 'gross_captured_including_tax_before_adjustments',
                'evidence_contract' => PaddlePurchaseEvidence::VERSION,
                'order_id' => $transactionId,
                'plan_family' => $planFamily,
                'billing_interval' => in_array($customData['plan'] ?? null, ['monthly', 'yearly'], true) ? $customData['plan'] : null,
            ], fn ($value) => $value !== null && $value !== ''),
        );

        return $eventId;
    }

    private function startsTrial(array $data, array $customData): bool
    {
        $days = $customData['trial_days'] ?? null;

        return is_string($days) && ctype_digit($days) && (int) $days > 0
            && ($data['status'] ?? null) === 'completed';
    }

    private function recordTrialStart(User $user, object $transaction, array $payload, ?string $planFamily, array $customData): ?string
    {
        $transactionId = (string) ($transaction->paddle_id ?? data_get($payload, 'data.id', ''));
        if ($transactionId === '') {
            return null;
        }

        $interval = in_array($customData['plan'] ?? null, ['monthly', 'yearly'], true) ? $customData['plan'] : null;
        $currency = strtoupper((string) (data_get($payload, 'data.currency_code') ?: config('plans.currency', 'ILS')));
        try {
            $occurredAt = Carbon::parse((string) ($payload['occurred_at'] ?? ''))->getTimestamp();
        } catch (\Throwable) {
            $occurredAt = Carbon::now()->getTimestamp();
        }

        $eventId = self::startTrialEventId($transactionId);
        $this->dispatch(
            self::START_TRIAL,
            $eventId,
            min($occurredAt, Carbon::now()->getTimestamp()),
            $this->sourceUrl('/subscriptions/success'),
            $this->userDataForUser($user),
            array_filter([
                'content_name' => $planFamily ? ucfirst($planFamily) . ' subscription' : 'Formy subscription',
                'content_category' => 'subscription',
                'content_ids' => $planFamily ? [$planFamily] : null,
                'currency' => $currency,
                'value' => 0,
                'predicted_ltv' => $planFamily && $interval ? self::planValue($planFamily, $interval) : null,
                'trial_days' => (int) $customData['trial_days'],
                'order_id' => $transactionId,
                'plan_family' => $planFamily,
                'billing_interval' => $interval,
            ], fn ($value) => $value !== null && $value !== ''),
        );

        return $eventId;
    }

    public function requestAllowsMarketing(?Request $request): bool
    {
        return $request?->headers->get(self::MARKETING_CONSENT_HEADER) === 'granted';
    }

    private function dispatch(
        string $eventName,
        string $eventId,
        int $eventTime,
        string $sourceUrl,
        array $userData,
        array $customData,
    ): void {
        if (!$this->enabled()) {
            // Consent was already granted here, so this is a lost conversion, not a skipped one.
            Log::warning('Meta conversion dropped because the Conversions API is not configured', [
                'event_name' => $eventName,
                'event_id' => $eventId,
                'has_pixel_id' => trim((string) config('services.meta_conversions.pixel_id')) !== '',
                'has_access_token' => trim((string) config('services.meta_conversions.access_token')) !== '',
            ]);

            return;
        }

        try {
            SendMetaConversion::dispatch([
                'event_name' => $eventName,
                'event_time' => $eventTime,
                'event_id' => $eventId,
                'event_source_url' => $sourceUrl,
                'action_source' => 'website',
                'user_data' => $userData,
                'custom_data' => $customData,
            ]);
        } catch (\Throwable $error) {
            Log::warning('Meta conversion could not be queued', [
                'event_name' => $eventName,
                'event_id' => $eventId,
                'error' => $error->getMessage(),
            ]);
        }
    }

    private function enabled(): bool
    {
        return trim((string) config('services.meta_conversions.pixel_id')) !== ''
            && trim((string) config('services.meta_conversions.access_token')) !== '';
    }

    private function userDataForUser(User $user, ?Request $request = null): array
    {
        return $this->userData(
            email: $user->email,
            phone: null,
            name: $user->name,
            externalId: 'formy-user-' . $user->getKey(),
            ip: $request?->ip() ?? data_get($user->meta, 'registration_ip'),
            userAgent: $request?->userAgent() ?? data_get($user->meta, 'registration_user_agent'),
            acquisition: is_array($user->acquisition_data) ? $user->acquisition_data : [],
        );
    }

    private function userData(
        ?string $email,
        ?string $phone,
        ?string $name,
        ?string $externalId,
        ?string $ip,
        ?string $userAgent,
        array $acquisition,
    ): array {
        [$firstName, $lastName] = $this->splitName($name);
        $data = [
            'em' => $this->hashed($this->normalizeEmail($email)),
            'ph' => $this->hashed($this->normalizePhone($phone)),
            'fn' => $this->hashed($this->normalizeName($firstName)),
            'ln' => $this->hashed($this->normalizeName($lastName)),
            'external_id' => $this->hashed($externalId),
            'client_ip_address' => filter_var($ip, FILTER_VALIDATE_IP) ? $ip : null,
            'client_user_agent' => is_string($userAgent) && trim($userAgent) !== ''
                ? mb_substr(trim($userAgent), 0, 500)
                : null,
            'fbp' => $this->metaBrowserId($acquisition['fbp'] ?? null),
            'fbc' => $this->fbc($acquisition),
        ];

        return array_filter($data, fn ($value) => $value !== null && $value !== [] && $value !== '');
    }

    private function requestAcquisition(Request $request, array $acquisition): array
    {
        $acquisition['fbp'] ??= $request->cookie('_fbp');
        $acquisition['fbc'] ??= $request->cookie('_fbc');
        return $acquisition;
    }

    private function hashed(?string $value): ?array
    {
        return $value !== null && $value !== '' ? [hash('sha256', $value)] : null;
    }

    private function normalizeEmail(?string $email): ?string
    {
        $value = is_string($email) ? mb_strtolower(trim($email)) : '';
        return $value !== '' ? $value : null;
    }

    private function normalizePhone(?string $phone): ?string
    {
        $digits = preg_replace('/\D+/', '', (string) $phone);
        if ($digits === '') {
            return null;
        }
        if (str_starts_with($digits, '00')) {
            $digits = substr($digits, 2);
        } elseif (str_starts_with($digits, '0') && strlen($digits) >= 9 && strlen($digits) <= 10) {
            $digits = '972' . substr($digits, 1);
        }
        return $digits;
    }

    private function normalizeName(?string $name): ?string
    {
        $value = is_string($name) ? mb_strtolower(trim($name)) : '';
        return $value !== '' ? $value : null;
    }

    private function splitName(?string $name): array
    {
        $parts = preg_split('/\s+/u', trim((string) $name), 2, PREG_SPLIT_NO_EMPTY) ?: [];
        return [$parts[0] ?? null, $parts[1] ?? null];
    }

    private function metaBrowserId(mixed $value): ?string
    {
        if (!is_string($value)) {
            return null;
        }
        $value = trim($value);
        return preg_match('/^fb\.\d+\.\d{10,16}\.[A-Za-z0-9._-]{1,512}$/', $value) ? $value : null;
    }

    private function fbc(array $acquisition): ?string
    {
        $existing = $this->metaBrowserId($acquisition['fbc'] ?? null);
        if ($existing !== null) {
            return $existing;
        }

        $fbclid = $acquisition['fbclid'] ?? null;
        if (!is_string($fbclid) || !preg_match('/^[A-Za-z0-9._-]{1,512}$/', $fbclid)) {
            return null;
        }

        try {
            $capturedAt = Carbon::parse($acquisition['captured_at'] ?? 'now')->getTimestampMs();
        } catch (\Throwable) {
            $capturedAt = now()->getTimestampMs();
        }

        return "fb.1.{$capturedAt}.{$fbclid}";
    }

    private function sourceUrl(?string $candidate, string $fallback = '/'): string
    {
        $base = rtrim((string) config('app.front_url', 'https://formy.co.il'), '/');
        if ($base === '') {
            $base = 'https://formy.co.il';
        }
        if (is_string($candidate) && str_starts_with($candidate, '/')) {
            return $base . '/' . ltrim($candidate, '/');
        }
        if (is_string($candidate)) {
            $parts = parse_url($candidate);
            $baseParts = parse_url($base);
            if (in_array($parts['scheme'] ?? null, ['http', 'https'], true)
                && isset($parts['host'], $baseParts['host'])
                && strtolower($parts['host']) === strtolower($baseParts['host'])) {
                return $candidate;
            }
        }

        return $base . '/' . ltrim($fallback, '/');
    }

    private function timestamp(mixed $value): int
    {
        try {
            return Carbon::parse($value ?? 'now')->getTimestamp();
        } catch (\Throwable) {
            return time();
        }
    }

    private function majorAmount(mixed $minorAmount, string $currency): ?float
    {
        if (!is_numeric($minorAmount)) {
            return null;
        }
        try {
            $subunit = (new ISOCurrencies())->subunitFor(new Currency($currency));
        } catch (\Throwable) {
            $subunit = 2;
        }
        return (float) $minorAmount / (10 ** $subunit);
    }

    private function resolvePlanFamily(array $items): ?string
    {
        foreach ($items as $item) {
            $tier = BillingHelper::tierForProductId(data_get($item, 'price.product_id'));
            if (in_array($tier, ['lite', 'basic', 'pro'], true)) {
                return $tier;
            }
        }
        return null;
    }
}
