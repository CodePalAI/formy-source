<?php

namespace App\Http\Controllers\Audit;

use App\Http\Controllers\Controller;
use App\Http\Requests\Audit\TrackAuditEventRequest;
use App\Models\AdminAuditLog;
use App\Service\Audit\AuditLogger;
use App\Service\Audit\AuthoringRoutePolicy;
use App\Service\Audit\CheckoutEvidencePolicy;
use App\Service\Audit\PublicTemplateEventPolicy;
use App\Service\Audit\RequestContext;
use App\Service\Audit\SendStepEventPolicy;
use Illuminate\Http\JsonResponse;

/**
 * The browser's side of the audit trail.
 *
 * A Nuxt single-page app navigates without touching the API, so "which pages
 * did this person look at" is a question the server cannot answer on its own —
 * there is no request to observe. Nothing short of a beacon from the client
 * records it, which is why this endpoint exists and why it is public: the
 * guest sessions are the ones worth having. A visitor who reads pricing three
 * times and never registers is exactly the row an operator wants, and
 * requiring a token would drop precisely those.
 *
 * Being public, everything it accepts is attacker-controlled, so:
 *
 *  - the action must come from a fixed allowlist, never free text, or the log
 *    fills with forged `user.block` entries;
 *  - the row is always written as its true actor — the authenticated user when
 *    a token is present, a guest otherwise — never as whoever the payload
 *    claims;
 *  - the category and the target *kind* are pinned per event by the allowlist
 *    rather than derived or accepted, so a caller can neither reach the admin
 *    trail nor file a fabricated row against an arbitrary account;
 *  - events that only make sense for a signed-in user are demoted to plain
 *    navigation when there is no token, because from a guest they are pure
 *    invention;
 *  - every row is stamped as client-reported, so an operator can tell an
 *    unverified claim from something the server observed itself;
 *  - the response is a bare 202 that reveals nothing, including whether the
 *    event was kept, sampled out, or dropped by config.
 */
class AuditTrackController extends Controller
{
    /**
     * Events a browser may report. Anything not listed here is rejected by
     * validation.
     *
     * Each entry pins three things the client is *not* allowed to choose:
     *
     *  - `summary`, the sentence stored on the row;
     *  - `category`, because deriving it from the action name would let a
     *    caller post `submission.viewed` and land in the same category as
     *    server-written `submission.created` rows;
     *  - `target`, the only kind of record this event may point at, because
     *    the target is resolved to a real name and email in the console — so
     *    an unconstrained one lets an anonymous caller fabricate a row that
     *    reads as though it were about any account they name.
     *
     * `guest` marks the events that are meaningful without a session. The rest
     * are demoted to navigation when nobody is signed in.
     *
     * @var array<string, array{summary: string, category: string, target: string|null, guest: bool}>
     */
    public const ALLOWED_EVENTS = [
        'template.selected' => ['summary' => 'Browser reported a public template selection; selector identity is not established.', 'category' => AdminAuditLog::CATEGORY_FORM, 'target' => null, 'guest' => true],
        'navigation.page_view' => ['summary' => 'Page viewed.', 'category' => AdminAuditLog::CATEGORY_NAVIGATION, 'target' => null, 'guest' => true],
        'navigation.search' => ['summary' => 'Search performed.', 'category' => AdminAuditLog::CATEGORY_NAVIGATION, 'target' => null, 'guest' => true],
        'navigation.external_link' => ['summary' => 'Outbound link followed.', 'category' => AdminAuditLog::CATEGORY_NAVIGATION, 'target' => null, 'guest' => true],
        'navigation.download' => ['summary' => 'File downloaded.', 'category' => AdminAuditLog::CATEGORY_NAVIGATION, 'target' => null, 'guest' => true],
        'checkout.viewed' => ['summary' => 'Legacy pricing or checkout-route view; not an opened checkout.', 'category' => AdminAuditLog::CATEGORY_BILLING, 'target' => null, 'guest' => true],
        'checkout.started' => ['summary' => 'Legacy client-reported checkout intent.', 'category' => AdminAuditLog::CATEGORY_BILLING, 'target' => null, 'guest' => true],
        'checkout.abandoned' => ['summary' => 'Legacy client-reported exit; outcome unknown.', 'category' => AdminAuditLog::CATEGORY_BILLING, 'target' => null, 'guest' => true],
        'pricing.viewed' => ['summary' => 'Pricing page viewed.', 'category' => AdminAuditLog::CATEGORY_BILLING, 'target' => null, 'guest' => true],
        'checkout.plan_selected' => ['summary' => 'Paid plan selected; checkout not yet observed.', 'category' => AdminAuditLog::CATEGORY_BILLING, 'target' => null, 'guest' => true],
        'checkout.open_requested' => ['summary' => 'Checkout opening requested.', 'category' => AdminAuditLog::CATEGORY_BILLING, 'target' => null, 'guest' => true],
        'checkout.opened' => ['summary' => 'Browser reported the payment frame loaded.', 'category' => AdminAuditLog::CATEGORY_BILLING, 'target' => null, 'guest' => true],
        'checkout.failed' => ['summary' => 'Browser reported a checkout failure.', 'category' => AdminAuditLog::CATEGORY_BILLING, 'target' => null, 'guest' => true],
        'checkout.closed' => ['summary' => 'Browser reported checkout closed; payment outcome unknown.', 'category' => AdminAuditLog::CATEGORY_BILLING, 'target' => null, 'guest' => true],
        'checkout.completion_reported' => ['summary' => 'Browser reported checkout completion; not verified payment.', 'category' => AdminAuditLog::CATEGORY_BILLING, 'target' => null, 'guest' => true],
        'checkout.return_viewed' => ['summary' => 'Checkout return page viewed; not payment evidence.', 'category' => AdminAuditLog::CATEGORY_BILLING, 'target' => null, 'guest' => true],
        'form.editor_opened' => ['summary' => 'Form editor opened.', 'category' => AdminAuditLog::CATEGORY_FORM, 'target' => 'form', 'guest' => false],
        'form.share_opened' => ['summary' => 'Form share screen opened.', 'category' => AdminAuditLog::CATEGORY_FORM, 'target' => 'form', 'guest' => false],
        'form.preview_opened' => ['summary' => 'Form preview opened.', 'category' => AdminAuditLog::CATEGORY_FORM, 'target' => 'form', 'guest' => false],
        'submission.viewed' => ['summary' => 'Form responses screen opened.', 'category' => AdminAuditLog::CATEGORY_SUBMISSION, 'target' => 'form', 'guest' => false],
        // Only through SendStepEventPolicy: a step and an action from fixed lists.
        'form.send_step' => ['summary' => 'Browser reported a send-step action on the share page; not a delivery.', 'category' => AdminAuditLog::CATEGORY_FORM, 'target' => 'form', 'guest' => false],
        'user.settings_opened' => ['summary' => 'Account settings opened.', 'category' => AdminAuditLog::CATEGORY_NAVIGATION, 'target' => null, 'guest' => false],
        // Counts referrals offered, not accounts opened: Cardcom reports those.
        'integration.cardcom_partner_link_opened' => ['summary' => 'Browser reported the Cardcom signup link opened; no account opening is implied.', 'category' => AdminAuditLog::CATEGORY_INTEGRATION, 'target' => null, 'guest' => false],
    ];

    public function store(TrackAuditEventRequest $request, AuthoringRoutePolicy $routes, PublicTemplateEventPolicy $templates): JsonResponse
    {
        if (!config('audit.tracking.enabled', true)) {
            return $this->accepted();
        }

        $action = (string) $request->validated('event');
        $url = RequestContext::redactUrl((string) $request->validated('url'));

        if ($action === SendStepEventPolicy::EVENT) {
            $step = app(SendStepEventPolicy::class)->resolve($request);
            if ($step !== null) {
                AuditLogger::record($action, [
                    'category' => AdminAuditLog::CATEGORY_FORM,
                    'target' => $step['form'],
                    'workspace_id' => $step['form']->workspace_id,
                    'summary' => self::ALLOWED_EVENTS[$action]['summary'],
                    'url' => SendStepEventPolicy::PATH, 'referrer' => null, 'search_query' => null,
                    'session_id' => $request->validated('visitor_id'), 'meta' => $step['meta'],
                ]);
            }

            return $this->accepted();
        }

        $authoring = null;
        if ($routes->isFormContext($request)) {
            $authoring = $routes->resolve($request);
            if ($authoring === null) {
                return $this->accepted();
            }
            $url = $authoring['path'];
        } elseif ($this->isIgnored($url)) {
            return $this->accepted();
        }
        if ($action === 'template.selected'
            || ($request->validated('properties')['template_contract'] ?? null) === PublicTemplateEventPolicy::CONTRACT) {
            $selection = $templates->resolve($request);
            if ($selection !== null) {
                AuditLogger::record('template.selected', [
                    'category' => AdminAuditLog::CATEGORY_FORM,
                    'target' => null, 'target_id' => null,
                    'summary' => self::ALLOWED_EVENTS['template.selected']['summary'],
                    'url' => $selection['path'], 'referrer' => null, 'search_query' => null,
                    'session_id' => $request->validated('visitor_id'), 'meta' => $selection,
                ]);
            }

            return $this->accepted();
        }
        $checkout = null;
        if (in_array($action, CheckoutEvidencePolicy::EVENTS, true)) {
            $checkout = app(CheckoutEvidencePolicy::class)->resolve($request);
            if ($checkout === null) {
                return $this->accepted();
            }
            $url = $checkout['path'];
        }

        $definition = self::ALLOWED_EVENTS[$action] ?? null;
        if ($definition === null) {
            return $this->accepted();
        }

        // An unverifiable claim about a form or an account is only worth
        // storing as such when we know who is making it. From a guest these
        // events are invention, so they keep the row but lose the standing.
        $isIdentified = $request->user() !== null;
        $category = $isIdentified || $definition['guest']
            ? $definition['category']
            : AdminAuditLog::CATEGORY_NAVIGATION;

        AuditLogger::record($action, [
            'status' => $action === 'checkout.failed' ? AdminAuditLog::STATUS_FAILURE : AdminAuditLog::STATUS_SUCCESS,
            'category' => $category,
            'target' => !$authoring && $isIdentified ? $definition['target'] : null,
            'target_id' => !$authoring && $isIdentified && $definition['target'] ? $request->validated('target_id') : null,
            'summary' => $definition['summary'],
            'url' => $url,
            'referrer' => $authoring || $checkout || AuthoringRoutePolicy::isFormUrl($request->validated('referrer'))
                ? null : $request->validated('referrer'),
            'search_query' => $authoring || $checkout ? null : ($request->validated('search') ?: RequestContext::searchQuery($url)),
            'duration_ms' => $request->validated('duration_ms'),
            // Falls back to the header/cookie inside AuditLogger when the body
            // carries nothing, so a `fetch` caller keeps working unchanged.
            'session_id' => $request->validated('visitor_id'),
            'meta' => $authoring
                ? $authoring + ['reported_by' => 'client']
                : ($checkout ?? $this->meta($request)),
        ]);

        return $this->accepted();
    }

    /**
     * Path prefixes we never want reported. Public form pages are excluded by
     * default: they are the highest-traffic surface in the product and their
     * views already have a purpose-built counter in `form_views`, so mirroring
     * them here would multiply the table for no new information.
     */
    private function isIgnored(?string $url): bool
    {
        $path = (string) parse_url((string) $url, PHP_URL_PATH);
        if ($path === '') {
            return false;
        }

        foreach ((array) config('audit.tracking.ignore_paths', []) as $prefix) {
            if (str_starts_with($path, (string) $prefix)) {
                return true;
            }
        }

        return false;
    }

    /**
     * @return array<string, mixed>
     */
    private function meta(TrackAuditEventRequest $request): array
    {
        return array_filter([
            'title' => $request->validated('title'),
            // Redacted like the URL is: a caller can put anything here, and a
            // token that was stripped from `url` must not survive in `meta`.
            'path' => RequestContext::redactUrl($request->validated('path')),
            // Screen size separates "the layout broke on mobile" from "the
            // user left", which the device label alone cannot.
            'viewport' => $request->validated('viewport'),
            'locale' => $request->validated('locale'),
            'properties' => $request->validated('properties'),
            // Provenance. Every other row in this table is something the server
            // watched happen; these are things a browser said happened. An
            // operator reading a row has to be able to tell the difference
            // before treating it as evidence.
            'reported_by' => 'client',
        ], static fn ($value) => $value !== null && $value !== '' && $value !== []);
    }

    /**
     * Deliberately contentless. The beacon is fire-and-forget — the client does
     * not read this — and telling an unauthenticated caller whether their event
     * was stored would leak the tracking configuration.
     */
    private function accepted(): JsonResponse
    {
        return response()->json(['ok' => true], 202);
    }
}
