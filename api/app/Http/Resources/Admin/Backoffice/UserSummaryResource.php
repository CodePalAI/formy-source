<?php

namespace App\Http\Resources\Admin\Backoffice;

use App\Models\Messaging\AccountMessagingConsent;
use App\Models\Messaging\MessagingSuppression;
use App\Models\Messaging\WhatsappWelcomeSend;
use App\Service\Acquisition\AcquisitionChannel;
use App\Service\Auth\AccountPhone;
use App\Service\Integrations\EmailRiskExemption;
use App\Service\Billing\BillingSource;
use App\Service\Billing\TrialHistory;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\RecipientConsent;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Carbon;

/**
 * Compact user representation for backoffice list and inspector views. Excludes
 * heavyweight relations and surfaces only flags the operators need to
 * triage support cases at a glance.
 */
class UserSummaryResource extends JsonResource
{
    /**
     * How many workspace names travel with each row.
     *
     * The table itself no longer renders them — membership moved into the
     * on-request detail panel, which wants the whole list rather than a
     * teaser. The relation is eager-loaded either way (ids and names only),
     * so a larger cap costs payload, not queries, and covers essentially
     * every real account; the count above stays authoritative beyond it.
     */
    public const WORKSPACE_PREVIEW_LIMIT = 10;

    public function toArray($request): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'email' => $this->email,
            'admin' => (bool) $this->admin,
            'moderator' => (bool) $this->moderator,
            'two_factor_enabled' => (bool) $this->two_factor_enabled,
            'plan_tier' => $this->backoffice_plan_tier,
            // Where that tier comes from: `paid`, `license`, `paddle_trial`,
            // `app_trial`, `staff_grant`, or null on Free. The `plan` filter
            // and the Paying / Trials counts run the same rule in SQL.
            'billing_source' => BillingSource::forUser($this->resource),
            'partners' => $this->backoffice_partner_connections ?? [],
            // The account's trial, current or past, and how it turned out.
            // Null when it never had one. The form that started it is named
            // only on the single-user read (UserController::show); the list
            // would pay an audit lookup per row for it.
            'trial' => TrialHistory::present($this->resource, (bool) $this->backoffice_include_trial_form),
            // Account feature flags granted from the support desk. Only the
            // enabled ones: the table answers "what does this account have",
            // and a withdrawn grant is history the lookup panel shows, not a
            // badge on a row.
            //
            // Always an array, never absent. The relation is only eager-loaded
            // on installs where some account holds a flag (see
            // UserController::baseQuery), and a key that appears and vanishes
            // with that is a contract the client would have to guess at.
            'feature_flags' => $this->relationLoaded('featureFlags')
                ? $this->featureFlags
                    ->where('enabled', true)
                    ->pluck('flag')
                    ->intersect(\App\Service\FeatureFlags\FeatureFlags::knownKeys())
                    ->values()
                : [],
            'is_blocked' => (bool) $this->is_blocked,
            'blocked_at' => optional($this->blocked_at)?->toIso8601String(),
            'email_verified_at' => optional($this->email_verified_at)?->toIso8601String(),
            'created_at' => optional($this->created_at)?->toIso8601String(),
            'workspaces_count' => $this->whenCounted('workspaces'),
            // Which workspaces this person actually belongs to. Eager-loaded
            // (never a per-row query) and capped for payload size — the count
            // above stays authoritative for "how many".
            'workspaces' => $this->whenLoaded('workspaces', fn () => $this->workspaces
                ->take(self::WORKSPACE_PREVIEW_LIMIT)
                ->map(fn ($workspace) => [
                    'id' => $workspace->id,
                    'name' => $workspace->name,
                ])
                ->values()),
            'forms_count' => $this->whenCounted('forms'),
            // Drafts the editor kept by itself when this person opened a
            // template or starter, never edited or published since. Not in
            // `forms_count`, which counts only forms they made their own.
            'auto_kept_drafts_count' => $this->whenHas('auto_kept_drafts_count', fn ($count) => (int) $count),
            // Total completed responses across all the user's forms. Lets
            // operators spot "built a form, got 0 responses" stuck users.
            'submissions_count' => $this->whenCounted('submissions'),
            // Last form created — a proxy for recent activity (we have no
            // last_login column) so operators can gauge dormancy.
            'last_form_at' => $this->last_form_at ? \Illuminate\Support\Carbon::parse($this->last_form_at)->toIso8601String() : null,
            // Real activity signal (updated by TrackUserActivity) so operators
            // can separate genuinely active accounts from dormant ones.
            'last_seen_at' => optional($this->last_seen_at)?->toIso8601String(),
            // A different question, and a stronger answer: `last_seen_at` says
            // a request arrived, `last_present_at` says a person moved — real
            // pointer/key/scroll input in a visible, focused tab, pinged at
            // most once a minute. Both writers skip impersonated sessions, so
            // an operator reading an account cannot make them look present.
            //
            // Shipped as a raw timestamp rather than an `is_online` boolean on
            // purpose: a boolean is only true at the instant it is serialized,
            // and the console renders these rows for thirty seconds at a time
            // between polls. The client derives the state against its own
            // clock so a dot cannot stay green after the fact.
            'last_present_at' => optional($this->last_present_at)?->toIso8601String(),
            // The page this account has open right now, as a route pattern
            // (`/forms/[slug]/edit`), from the page heartbeat every signed-in
            // tab sends. Null when no tab has reported within the online
            // window. Impersonated sessions never write it.
            'current_page' => $this->backoffice_current_page ?? null,
            'is_active' => $this->last_seen_at ? $this->last_seen_at->gt(now()->subDays(30)) : false,
            'days_since_signup' => $this->created_at ? (int) $this->created_at->diffInDays(now()) : null,
            // What we have already said to this person, so the directory can
            // answer "have we tried?" before an operator adds them to another
            // campaign. Counts every category, including transactional: the
            // felt volume is the total, not the marketing subset.
            //
            // `opened` is reported as what it is and never as "read". Apple's
            // Mail Privacy Protection fetches images for recipients who never
            // saw the message, which inflates opens for a large and unknown
            // share of any list — the deliverability breaker ignores opens for
            // exactly this reason. The client labels it accordingly.
            'email_engagement' => [
                'sent' => (int) ($this->emails_sent_count ?? 0),
                'opened' => (int) ($this->emails_opened_count ?? 0),
                'last_sent_at' => $this->last_email_at
                    ? Carbon::parse($this->last_email_at)->toIso8601String()
                    : null,
                'last_opened_at' => $this->last_email_opened_at
                    ? Carbon::parse($this->last_email_opened_at)->toIso8601String()
                    : null,
            ],
            // How the user heard about us — context for personalised outreach.
            'signup_source' => $this->hear_about_us,
            // The account mobile, for support to recognise a caller and reach
            // the person on WhatsApp. When and where it was given travel with
            // it; the WhatsApp state below is read only for one account.
            ...AccountPhone::fields($this->phone),
            'phone_added_at' => optional($this->phone_added_at)?->toIso8601String(),
            'phone_source' => data_get($this->meta, AccountPhone::SOURCE_KEY),
            // The new-account email limit (EmailIntegration::riskLimitReached):
            // when its window ends, and an admin's early exemption, if any.
            'email_risk_window_ends_at' => EmailRiskExemption::windowEndsAt($this->resource)?->toIso8601String(),
            'email_risk_exempt' => EmailRiskExemption::forUser($this->resource),
            'signup_intent' => $this->signup_intent,
            'signup_template_slug' => $this->signup_template_slug,
            'whatsapp' => $this->backoffice_include_whatsapp ? $this->whatsappState() : null,
            // First-touch acquisition: how / from where the user reached us.
            // Blank for accounts created before first-touch capture shipped.
            'acquisition' => [
                // The channel every report shows. `recorded_channel` is the
                // label stored at signup; the two differ only for an account
                // stored before the AI-assistant channel existed whose own
                // source or referrer names an assistant.
                'channel' => AcquisitionChannel::forUser($this->resource),
                'recorded_channel' => $this->acquisition_channel,
                'source' => $this->first_utm_source,
                'medium' => $this->first_utm_medium,
                'campaign' => $this->first_utm_campaign,
                'landing_page' => $this->first_landing_page,
                'referrer_domain' => $this->first_referrer_domain,
                // Full referring URL (which page / post sent them) — far more
                // actionable than the bare domain for referral / social traffic.
                'referrer' => $this->first_referrer,
                // Search query when we actually have it: the paid keyword
                // (utm_term) or, for the few engines that still pass it, the
                // organic query parsed from the referrer. Usually null for
                // Google organic ("not provided").
                'search_term' => $this->resolveSearchTerm(),
                // The rest of the first-touch capture, which until now lived
                // only in the JSON blob and so was invisible to operators.
                // `utm_content` is how an ad's creative variant is identified
                // and the click ids are what reconcile a sign-up against a
                // Google Ads / Meta report, which is exactly the question
                // marketing brings to this table.
                'content' => $this->acquisitionValue('utm_content'),
                'gclid' => $this->acquisitionValue('gclid'),
                'fbclid' => $this->acquisitionValue('fbclid'),
                'language' => $this->acquisitionValue('language'),
                // "390×844" — the screen the first visit happened on, which is
                // the closest thing we have to "did they arrive on a phone".
                'screen' => $this->resolveScreen(),
                // When first touch was captured. Distinct from `created_at`:
                // the gap between the two is time-to-signup.
                'captured_at' => $this->acquisitionValue('captured_at'),
            ],
        ];
    }

    /**
     * The account's WhatsApp standing, for the single-account read: the
     * latest permission and the notice it was given under, whether its number
     * replied "הסר", and what became of its one welcome. Null for an account
     * with none of those, which keeps its detail identical to its list row.
     *
     * @return array<string, mixed>|null
     */
    private function whatsappState(): ?array
    {
        // An admin's own test sends record permission under their account;
        // that row speaks for the test only, never for the account holder.
        $consents = AccountMessagingConsent::query()
            ->where('user_id', $this->id)
            ->where('purpose', AccountMessagingConsent::PURPOSE_ACCOUNT_WELCOME)
            ->where('source', '!=', AccountMessagingConsent::SOURCE_ADMIN_TEST);
        $consent = (clone $consents)->where('channel', 'whatsapp')->latest('granted_at')->latest('id')->first();
        $phone = $this->phone === null ? null : PhoneNumber::parse($this->phone);
        // The SMS fallback needs a permission of its own, which only the
        // notice that named SMS (welcome_v2) gave.
        $smsConsent = $phone !== null && (clone $consents)->active()->where('channel', 'sms')
            ->where('recipient_hash', RecipientConsent::fingerprint($phone))->exists();
        // An opt-out on either channel stops the welcome and its fallback.
        $suppression = $phone === null ? null : MessagingSuppression::query()
            ->whereIn('channel', ['whatsapp', 'sms'])
            ->where('recipient_hash', RecipientConsent::fingerprint($phone))
            ->get()
            ->filter(fn (MessagingSuppression $row) => $row->isActive())
            ->sortByDesc('last_opt_out_at')
            ->first();
        $welcome = WhatsappWelcomeSend::query()
            ->with(['delivery:id,status,error_code,delivered_at,read_at,failed_at', 'smsDelivery:id,status,error_code'])
            ->where('user_id', $this->id)
            ->first();

        if ($phone === null && $consent === null && $welcome === null) {
            return null;
        }

        return [
            'consent' => $consent === null ? null : [
                'active' => $consent->revoked_at === null,
                'notice_version' => $consent->notice_version,
                'source' => $consent->source,
                'granted_at' => $consent->granted_at?->toIso8601String(),
                'revoked_at' => $consent->revoked_at?->toIso8601String(),
                'revoked_reason' => $consent->revoked_reason,
                'sms' => $smsConsent,
            ],
            'opted_out' => $suppression?->isActive() === true,
            'opted_out_at' => $suppression?->isActive() === true ? $suppression->last_opt_out_at?->toIso8601String() : null,
            'welcome' => $welcome === null ? null : [
                'id' => $welcome->id,
                'status' => $welcome->status,
                'skip_reason' => $welcome->skip_reason,
                'error_code' => $welcome->error_code,
                'intent' => $welcome->intent,
                'due_at' => $welcome->due_at?->toIso8601String(),
                'sent_at' => $welcome->sent_at?->toIso8601String(),
                'delivery_status' => $welcome->delivery?->status,
                'sms_status' => $welcome->sms_status,
                'sms_reason' => $welcome->sms_reason,
                'sms_sent_at' => $welcome->sms_sent_at?->toIso8601String(),
            ],
        ];
    }

    /**
     * A single scalar out of the first-touch JSON blob.
     *
     * The blob is operator-visible now, so anything non-scalar (a malformed
     * capture, a nested object) is dropped rather than rendered as "Array".
     */
    private function acquisitionValue(string $key): ?string
    {
        $data = is_array($this->acquisition_data) ? $this->acquisition_data : [];
        $value = $data[$key] ?? null;

        if (!is_scalar($value)) {
            return null;
        }

        $value = trim((string) $value);

        return $value === '' ? null : mb_substr($value, 0, 255);
    }

    /**
     * The first-visit screen as "width×height", or null when the capture
     * predates screen collection or arrived malformed.
     */
    private function resolveScreen(): ?string
    {
        $data = is_array($this->acquisition_data) ? $this->acquisition_data : [];
        $screen = $data['screen'] ?? null;

        if (!is_array($screen)) {
            return null;
        }

        $width = $screen['width'] ?? null;
        $height = $screen['height'] ?? null;

        if (!is_numeric($width) || !is_numeric($height)) {
            return null;
        }

        return ((int) $width) . '×' . ((int) $height);
    }

    /**
     * Resolve the search query behind an organic/paid search sign-up, or null
     * when it isn't available. Prefers the captured paid keyword (`utm_term`),
     * then falls back to a query parameter parsed from the referrer URL for
     * the search engines that still forward it.
     */
    private function resolveSearchTerm(): ?string
    {
        $data = is_array($this->acquisition_data) ? $this->acquisition_data : [];

        $term = $data['utm_term'] ?? null;
        if (is_string($term) && trim($term) !== '') {
            return mb_substr(trim($term), 0, 255);
        }

        $referrer = $this->first_referrer;
        if (!is_string($referrer) || $referrer === '') {
            return null;
        }

        $query = parse_url($referrer, PHP_URL_QUERY);
        if (!is_string($query) || $query === '') {
            return null;
        }

        parse_str($query, $params);
        // q: Google/Bing/DuckDuckGo/Yahoo/Ecosia/Brave, text: Yandex,
        // wd: Baidu, plus generic fallbacks.
        foreach (['q', 'query', 'text', 'wd', 'search', 'p'] as $key) {
            $value = $params[$key] ?? null;
            if (is_string($value) && trim($value) !== '') {
                return mb_substr(trim($value), 0, 255);
            }
        }

        return null;
    }
}
