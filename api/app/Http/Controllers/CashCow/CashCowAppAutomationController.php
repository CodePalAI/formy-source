<?php

namespace App\Http\Controllers\CashCow;

use App\Http\Controllers\Controller;
use App\Models\BulkSend;
use App\Models\CashCow\CashCowAutomation;
use App\Models\CashCow\CashCowOrderDispatch;
use App\Models\CashCow\CashCowStore;
use App\Models\Forms\Form;
use App\Models\User;
use App\Service\CashCow\Api\CashCowApi;
use App\Service\CashCow\Api\CashCowApiException;
use App\Service\CashCow\Api\CashCowApiOrder;
use App\Service\CashCow\CashCowAutomationRules;
use App\Service\CashCow\CashCowAvailability;
use App\Service\CashCow\CashCowFormFields;
use App\Service\CashCow\CashCowOrderData;
use App\Service\CashCow\CashCowStorefrontConfig;
use App\Service\Plans\PlanPolicy;
use App\Services\BulkSend\BulkSendService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * After-purchase rules: list, create, change, pause, remove, and send a sample
 * to the merchant before any customer gets one.
 *
 * Creating or resuming a rule needs Bulk Send on the workspace's plan (Lite and
 * up); reading, pausing and removing never do, so a lapsed plan cannot leave a
 * merchant unable to see or stop what they set up.
 */
class CashCowAppAutomationController extends Controller
{
    use ResolvesLinkedCashCowStore;

    private const MAX_RULES = 10;

    public function index(Request $request): JsonResponse
    {
        $store = $this->linkedStore($request);

        $rules = CashCowAutomation::query()
            ->where('cashcow_store_id', $store->id)
            ->where('status', '!=', CashCowAutomation::STATUS_ARCHIVED)
            ->with('form')
            ->orderBy('id')
            ->get();

        return response()->json([
            'automations' => $rules->map(fn (CashCowAutomation $rule) => $this->present($rule))->values(),
            'plan' => [
                'after_purchase' => PlanPolicy::workspaceHasFeature($store->workspace, 'bulk_send'),
                'phone_delivery' => PlanPolicy::workspaceHasFeature($store->workspace, 'phone_delivery'),
            ],
            'sms_attestation' => $store->sms_attestation ? ['at' => $store->sms_attestation['at'] ?? null] : null,
            'order_keys' => collect(CashCowOrderData::KEYS)->map(fn ($label, $key) => ['key' => $key, 'label' => $label])->values(),
            'statuses' => collect(CashCowOrderData::SENDABLE_STATUSES)->map(fn ($status) => [
                'code' => $status,
                'label' => CashCowOrderData::STATUS_LABELS[$status],
            ])->values(),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $store = $this->linkedStore($request);
        $this->assertPlan($store);
        $form = $this->form($request, $store);

        abort_if(
            CashCowAutomation::query()->where('cashcow_store_id', $store->id)->where('status', '!=', CashCowAutomation::STATUS_ARCHIVED)->count() >= self::MAX_RULES,
            422,
            trans('messages.cashcow.automations.too_many'),
        );

        $rules = CashCowAutomationRules::normalize($request->all(), $form, $store, $store->workspace);
        $form = $this->readyForMode($request, $store, $form, $rules['mode']);

        $rule = CashCowAutomation::create([
            'cashcow_store_id' => $store->id,
            'form_id' => $form->id,
            'status' => CashCowAutomation::STATUS_ACTIVE,
            'form_revision' => (int) $form->definition_revision,
            'enabled_at' => now(),
            'created_by' => $store->linked_by,
            ...$rules,
        ]);

        Log::info('cashcow.automation.created', ['automation_id' => $rule->id, 'store_id' => $store->id, 'mode' => $rule->mode]);

        return response()->json(['automation' => $this->present($rule->load('form'))], 201);
    }

    public function update(Request $request, int $automation): JsonResponse
    {
        $store = $this->linkedStore($request);
        $rule = $this->rule($store, $automation);

        if ($request->input('status') === CashCowAutomation::STATUS_PAUSED && ! $request->has('form_id')) {
            $rule->forceFill([
                'status' => CashCowAutomation::STATUS_PAUSED,
                'pause_reason' => CashCowAutomation::PAUSE_BY_MERCHANT,
                'paused_at' => now(),
            ])->save();

            return response()->json(['automation' => $this->present($rule->load('form'))]);
        }

        $this->assertPlan($store);
        $form = $request->has('form_id') ? $this->form($request, $store) : Form::query()->findOrFail($rule->form_id);
        $input = $request->has('mode') ? $request->all() : array_merge($this->present($rule), $request->all());
        $rules = CashCowAutomationRules::normalize($input, $form, $store, $store->workspace);
        $form = $this->readyForMode($request, $store, $form, $rules['mode']);

        $resuming = ! $rule->isActive();

        $rule->forceFill([
            'form_id' => $form->id,
            ...$rules,
            'status' => CashCowAutomation::STATUS_ACTIVE,
            'pause_reason' => null,
            'paused_at' => null,
            // The merchant just reviewed the rule against the form as it is now.
            'form_revision' => (int) $form->definition_revision,
            // Resuming sends to new orders only; nothing that came in while
            // the rule was paused is sent behind the merchant's back.
            'enabled_at' => $resuming ? now() : $rule->enabled_at,
        ])->save();

        return response()->json(['automation' => $this->present($rule->load('form'))]);
    }

    public function destroy(Request $request, int $automation): JsonResponse
    {
        $store = $this->linkedStore($request);
        $rule = $this->rule($store, $automation);

        $rule->forceFill(['status' => CashCowAutomation::STATUS_ARCHIVED, 'paused_at' => now()])->save();

        return response()->json(['archived' => true]);
    }

    /**
     * Sends the rule's form, filled from the store's latest order (or a made-up
     * one), to the Formy account that linked the store — so the merchant sees
     * exactly what a customer will.
     */
    public function test(Request $request, int $automation, CashCowApi $api): JsonResponse
    {
        $store = $this->linkedStore($request);
        $this->assertPlan($store);
        $rule = $this->rule($store, $automation);
        $form = Form::query()->findOrFail($rule->form_id);
        $actor = $store->linked_by ? User::query()->find($store->linked_by) : null;

        abort_if($actor === null || ! Gate::forUser($actor)->allows('update', $store->workspace), 422, trans('messages.cashcow.automations.test_no_recipient'));

        $order = $this->sampleOrder($store, $api);
        $service = BulkSendService::make();
        $mode = $rule->mode === CashCowAutomation::MODE_SIGN ? BulkSend::MODE_SIGN : BulkSend::MODE_FILL;

        try {
            $bulk = $service->prepare(
                $form,
                [[
                    'email' => $actor->email,
                    'name' => $actor->name,
                    'prefill' => CashCowOrderData::prefill((array) ($rule->field_map ?? []), $order),
                ]],
                trans('messages.cashcow.dispatch.test_batch_name', ['store' => $store->name ?: $store->cashcow_store_id]),
                $actor,
                (int) $form->definition_revision,
                $mode,
            );
            $bulk->forceFill([
                'origin' => BulkSend::ORIGIN_CASHCOW,
                'origin_context' => [
                    'store_name' => $store->name,
                    'store_email' => $store->owner_email,
                    'order_number' => (string) $order->id,
                    'test' => true,
                ],
                'delivery_channel' => 'email',
            ])->save();
            $bulk = $service->dispatch($actor, $bulk);
        } catch (\App\Exceptions\PlanLimitException) {
            return response()->json(['message' => trans('messages.cashcow.automations.test_quota'), 'code' => 'cashcow.quota'], 422);
        } catch (Throwable $exception) {
            report($exception);

            return response()->json(['message' => trans('messages.cashcow.automations.test_failed'), 'code' => 'cashcow.test_failed'], 422);
        }

        return response()->json([
            'sent_to' => $actor->email,
            'sent' => $bulk->sent_count > 0,
        ]);
    }

    /** Recent orders, for the mapping table's sample values and the product picker. */
    public function recentOrders(Request $request, CashCowApi $api): JsonResponse
    {
        $store = $this->linkedStore($request);

        if (! $store->hasApiAccess()) {
            return response()->json(['available' => false, 'orders' => []]);
        }

        try {
            $result = $api->orders((string) $store->account_token, (int) $store->cashcow_store_id, [], null, 60);
        } catch (CashCowApiException) {
            return response()->json(['available' => false, 'orders' => []]);
        }

        return response()->json([
            'available' => true,
            'orders' => array_map(fn (CashCowApiOrder $order) => [
                'id' => $order->id,
                'status' => $order->status,
                'status_label' => CashCowOrderData::STATUS_LABELS[$order->status] ?? null,
                'ordered_at' => $order->orderedAt?->toIso8601String(),
                'customer_first_name' => $order->firstName,
                'total' => $order->total,
                'products' => array_map(fn (array $product) => ['id' => $product['id'], 'name' => $product['name']], $order->products),
                'values' => CashCowOrderData::values($order),
            ], array_slice($result['orders'], 0, 10)),
        ]);
    }

    public function attest(Request $request): JsonResponse
    {
        $store = $this->linkedStore($request);
        $request->validate(['accepted' => ['required', 'accepted']]);

        $store->forceFill(['sms_attestation' => [
            'at' => now()->toIso8601String(),
            'by' => 'cashcow_store_admin',
            'version' => 1,
        ]])->save();

        Log::info('cashcow.sms.attested', ['store_id' => $store->id]);

        return response()->json(['sms_attestation' => ['at' => $store->sms_attestation['at']]]);
    }

    public function withdrawAttestation(Request $request): JsonResponse
    {
        $store = $this->linkedStore($request);

        $store->forceFill(['sms_attestation' => null])->save();
        CashCowAutomation::query()->where('cashcow_store_id', $store->id)->update(['send_sms' => false]);

        return response()->json(['sms_attestation' => null]);
    }

    /** @return array<string,mixed> */
    private function present(CashCowAutomation $rule): array
    {
        $since = now()->subDays(30);
        $counts = CashCowOrderDispatch::query()
            ->where('cashcow_automation_id', $rule->id)
            ->where('created_at', '>=', $since)
            ->selectRaw('status, count(*) as total')
            ->groupBy('status')
            ->pluck('total', 'status');

        return [
            'id' => $rule->id,
            'form_id' => $rule->form_id,
            'form' => $rule->form === null ? null : [
                'id' => $rule->form->id,
                'title' => $rule->form->title,
                'slug' => $rule->form->slug,
                'visibility' => $rule->form->visibility,
                'has_signature' => CashCowFormFields::collectsSignature($rule->form),
            ],
            'mode' => $rule->mode,
            'status' => $rule->status,
            'pause_reason' => $rule->pause_reason,
            'pause_message' => $rule->pause_reason && $rule->pause_reason !== CashCowAutomation::PAUSE_BY_MERCHANT
                ? trans('messages.cashcow.pause_reasons.'.$rule->pause_reason)
                : null,
            'statuses' => $rule->statusCodes(),
            'product_filter' => $rule->product_filter,
            'field_map' => (object) ($rule->field_map ?? []),
            'send_sms' => (bool) $rule->send_sms,
            'delay_minutes' => (int) $rule->delay_minutes,
            'enabled_at' => $rule->enabled_at?->toIso8601String(),
            'last_30_days' => [
                'sent' => (int) (($counts[CashCowOrderDispatch::STATUS_SENT] ?? 0) + ($counts[CashCowOrderDispatch::STATUS_COMPLETED_ON_STORE] ?? 0)),
                'attention' => (int) ($counts[CashCowOrderDispatch::STATUS_FAILED] ?? 0),
            ],
        ];
    }

    private function assertPlan(CashCowStore $store): void
    {
        if (! CashCowAvailability::availableFor($store)) {
            abort(response()->json(['message' => trans('messages.cashcow.errors.unavailable'), 'code' => 'cashcow.unavailable'], 503));
        }

        if (! PlanPolicy::workspaceHasFeature($store->workspace, 'bulk_send')) {
            abort(response()->json([
                'message' => trans('messages.cashcow.automations.plan_required'),
                'code' => 'cashcow.plan_required',
            ], 403));
        }
    }

    private function form(Request $request, CashCowStore $store): Form
    {
        $request->validate(['form_id' => ['required', 'integer']]);

        $form = Form::query()->where('workspace_id', $store->workspace_id)->find((int) $request->input('form_id'));

        abort_if($form === null, 422, trans('messages.cashcow.placements.form_missing'));

        return $form;
    }

    /**
     * A fill rule needs a form anyone can open; a sign rule needs a document
     * addressed to the recipient. If the form has no signing step yet, the
     * merchant confirms adding one — the same single step Bulk Send adds.
     */
    private function readyForMode(Request $request, CashCowStore $store, Form $form, string $mode): Form
    {
        if ($mode === CashCowAutomation::MODE_FILL) {
            abort_unless(CashCowStorefrontConfig::usable($form, (int) $store->workspace_id), 422, trans('messages.cashcow.placements.form_not_public'));

            return $form;
        }

        $service = BulkSendService::make();

        if ($service->blockersFor($form, BulkSend::MODE_SIGN, 1) === []) {
            return $form;
        }

        if (! $request->boolean('add_recipient_step')) {
            abort(response()->json([
                'message' => trans('messages.cashcow.automations.sign_needs_step'),
                'code' => 'cashcow.sign_needs_step',
            ], 422));
        }

        $actor = $store->linked_by ? User::query()->find($store->linked_by) : null;
        abort_if($actor === null, 422, trans('messages.cashcow.automations.test_no_recipient'));

        return $service->ensureRecipientStep($actor, $form, (int) $form->definition_revision);
    }

    private function rule(CashCowStore $store, int $id): CashCowAutomation
    {
        return CashCowAutomation::query()
            ->where('cashcow_store_id', $store->id)
            ->where('status', '!=', CashCowAutomation::STATUS_ARCHIVED)
            ->findOrFail($id);
    }

    private function sampleOrder(CashCowStore $store, CashCowApi $api): CashCowApiOrder
    {
        if ($store->hasApiAccess()) {
            try {
                $latest = $api->orders((string) $store->account_token, (int) $store->cashcow_store_id, [], null, 60)['orders'][0] ?? null;
                if ($latest instanceof CashCowApiOrder) {
                    return $latest;
                }
            } catch (CashCowApiException) {
                // A made-up order shows the shape just as well.
            }
        }

        return CashCowApiOrder::fromResponse([
            'Id' => 1001,
            'OrderStatus' => CashCowApiOrder::STATUS_PAID,
            'FirstName' => 'ישראל',
            'LastName' => 'ישראלי',
            'Email' => 'customer@example.com',
            'Phone' => '0501234567',
            'StreetNameAndNumber' => 'הרצל 1',
            'City' => 'תל אביב',
            'OrderDate' => now()->toIso8601String(),
            'TotalPrice' => 149.9,
            'Products' => [['Id' => 1, 'Name' => 'מוצר לדוגמה', 'Qty' => 1, 'Total' => 149.9]],
        ]);
    }
}
