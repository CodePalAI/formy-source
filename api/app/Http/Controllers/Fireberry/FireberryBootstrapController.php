<?php

namespace App\Http\Controllers\Fireberry;

use App\Http\Controllers\Controller;
use App\Models\Partners\PartnerConnection;
use App\Models\Partners\PartnerEvent;
use App\Service\Fireberry\FireberryAvailability;
use App\Service\Fireberry\Send\FireberrySms;
use App\Service\Fireberry\Templates\StarterTemplates;
use App\Service\Fireberry\Templates\TemplatePresenter;
use App\Service\Partners\Connections\PartnerConnections;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * What a component may know before anyone signs in.
 *
 * Neither endpoint receives card data, names or emails — only the
 * organization's GUID and timings — so nothing about a customer leaves
 * Fireberry before a person chooses to connect. The starter forms come
 * with it, so a component can show a customer's own form, filled from
 * their card inside the browser, before anyone signs in.
 */
class FireberryBootstrapController extends Controller
{
    public function show(Request $request, TemplatePresenter $presenter): JsonResponse
    {
        $org = (string) $request->query('org', '');
        $available = FireberryAvailability::availableForOrg($org);

        $reason = match (true) {
            ! FireberryAvailability::enabled() => 'unavailable',
            ! FireberryAvailability::orgAllowed($org) => 'org_not_allowed',
            default => null,
        };

        $basic = (array) config('plans.tiers.basic.price', []);

        return response()->json([
            'available' => $available,
            'reason' => $reason,
            'message' => $reason !== null ? trans('fireberry.errors.' . $reason) : null,
            'plan' => [
                'name' => (string) config('plans.tiers.basic.name', 'Basic'),
                'currency' => (string) config('plans.currency', 'ILS'),
                'monthly' => isset($basic['monthly']) ? (float) $basic['monthly'] : null,
                'yearly_monthly' => isset($basic['yearly']) ? (float) $basic['yearly'] : null,
                'signed_documents' => config('plans.tiers.basic.limits.signed_submissions_limit'),
            ],
            'trial' => [
                'days' => (int) config('fireberry.trial.days', 14),
                // Only where SMS can be delivered at all; otherwise the trial has none to offer.
                'sms' => FireberrySms::available(null) ? (int) config('fireberry.trial.sms_allowance', 20) : 0,
                'test_completions' => (int) config('fireberry.trial.test_completions_cap', 5),
            ],
            'starters' => $available
                ? array_map(fn (array $starter) => $presenter->presentStarter($starter), StarterTemplates::all())
                : [],
        ])->header('Cache-Control', 'private, max-age=300');
    }

    public function beacon(Request $request): JsonResponse
    {
        $data = $request->validate([
            'org_id' => ['required', 'string', 'max:64'],
            'component' => ['required', 'string', 'in:side,record,global'],
            'event' => ['required', 'string', 'in:' . implode(',', [
                PartnerEvent::EVENT_FIRST_OPEN, PartnerEvent::EVENT_PANEL_OPEN, PartnerEvent::EVENT_FIRST_PREVIEW,
            ])],
            'value_ms' => ['nullable', 'integer', 'min:0', 'max:600000'],
        ]);

        if (! FireberryAvailability::enabled() || ! FireberryAvailability::isGuid($data['org_id'])) {
            return response()->json(['recorded' => false], 202);
        }

        $connections = PartnerConnections::make();
        $connection = $connections->seen(PartnerConnection::PARTNER_FIREBERRY, $data['org_id']);
        $connections->event(
            PartnerConnection::PARTNER_FIREBERRY,
            $connection,
            $data['org_id'],
            $data['event'],
            $data['component'],
            $data['value_ms'] ?? null,
        );

        return response()->json(['recorded' => true], 202);
    }
}
