<?php

namespace App\Service\CashCow;

use App\Exceptions\BulkInviteCapReachedException;
use App\Exceptions\FormRevisionException;
use App\Exceptions\PlanLimitException;
use App\Models\BulkSend;
use App\Models\BulkSendRecipient;
use App\Models\CashCow\CashCowAutomation;
use App\Models\CashCow\CashCowOrderDispatch;
use App\Models\CashCow\CashCowStore;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Models\Workspace;
use App\Service\CashCow\Api\CashCowApi;
use App\Service\CashCow\Api\CashCowApiException;
use App\Service\CashCow\Api\CashCowApiOrder;
use App\Service\Forms\FormPrefillSanitizer;
use App\Service\Plans\PlanPolicy;
use App\Services\BulkSend\BulkSendService;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\RecipientConsent;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Log;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

/**
 * Sends one order's customer the form a rule names, or records exactly why not.
 *
 * The send is an ordinary one-recipient Bulk Send, so delivery, prefill, the
 * opened and completed timestamps, signing chains, quota reservation and
 * evidence are the ones Formy already proves elsewhere.
 *
 * Retrying follows the house rule for anything that may have reached a
 * person: only failures that happened before a message was handed over are
 * retried automatically (CashCow unreachable, the hourly invitation cap). Once
 * Bulk Send has been asked to deliver, the outcome is recorded as it is, and a
 * person decides whether to try again.
 */
final class CashCowDispatcher
{
    public const MAX_ATTEMPTS = 6;

    public const OUTCOME_DONE = 'done';

    public const OUTCOME_RETRY = 'retry';

    public function __construct(
        private readonly CashCowApi $api,
        private readonly CashCowAutomationGuard $guard,
    ) {}

    public static function make(): self
    {
        return new self(app(CashCowApi::class), CashCowAutomationGuard::make());
    }

    /** @return string `done`, or `retry` when the caller should try again later */
    public function run(int $dispatchId): string
    {
        $claimed = CashCowOrderDispatch::query()
            ->whereKey($dispatchId)
            ->where('status', CashCowOrderDispatch::STATUS_QUEUED)
            ->update([
                'status' => CashCowOrderDispatch::STATUS_SENDING,
                'attempts' => DB::raw('attempts + 1'),
                'updated_at' => now(),
            ]);

        if ($claimed === 0) {
            return self::OUTCOME_DONE;
        }

        /** @var CashCowOrderDispatch $dispatch */
        $dispatch = CashCowOrderDispatch::query()->with(['order', 'automation.form', 'automation.store.workspace'])->findOrFail($dispatchId);
        $automation = $dispatch->automation;
        $store = $automation?->store;

        if ($automation === null || $store === null || ! $store->isLinked() || $store->workspace === null) {
            return $this->finish($dispatch, CashCowOrderDispatch::STATUS_SKIPPED, 'disconnected');
        }

        if (! CashCowAvailability::availableFor($store)) {
            return $this->finish($dispatch, CashCowOrderDispatch::STATUS_SKIPPED, 'unavailable');
        }

        if (! $automation->isActive()) {
            return $this->finish($dispatch, CashCowOrderDispatch::STATUS_SKIPPED, 'paused');
        }

        if (! $store->hasApiAccess()) {
            return $this->finish($dispatch, CashCowOrderDispatch::STATUS_FAILED, 'access_lost');
        }

        try {
            $order = $this->freshOrder($store, (int) $dispatch->order->cashcow_order_id);
        } catch (CashCowApiException $exception) {
            if ($exception->isAccessLost()) {
                $this->guard->accessLost($store);

                return $this->finish($dispatch, CashCowOrderDispatch::STATUS_FAILED, 'access_lost');
            }

            return $this->retryOrFail($dispatch, 'cashcow_unreachable');
        }

        if ($order === null) {
            return $this->finish($dispatch, CashCowOrderDispatch::STATUS_SKIPPED, 'order_not_found');
        }

        if (! in_array($order->status, $automation->statusCodes(), true)) {
            return $this->finish($dispatch, CashCowOrderDispatch::STATUS_SKIPPED, 'status_changed');
        }

        if ($order->email === null) {
            return $this->finish($dispatch, CashCowOrderDispatch::STATUS_SKIPPED, 'no_email');
        }

        $workspace = $store->workspace;
        $form = Form::query()->find($automation->form_id);

        if ($form === null || ! $this->formReady($automation, $form, $workspace)) {
            $this->guard->pause($automation, CashCowAutomation::PAUSE_FORM_UNAVAILABLE);

            return $this->finish($dispatch, CashCowOrderDispatch::STATUS_FAILED, 'form_unavailable');
        }

        if ($automation->mode === CashCowAutomation::MODE_SIGN && (int) $form->definition_revision !== (int) $automation->form_revision) {
            $this->guard->pause($automation, CashCowAutomation::PAUSE_FORM_CHANGED);

            return $this->finish($dispatch, CashCowOrderDispatch::STATUS_FAILED, 'form_changed');
        }

        $fieldMap = (array) ($automation->field_map ?? []);
        $knownFields = FormPrefillSanitizer::fieldIds($form);
        if (array_diff(array_values($fieldMap), array_keys($knownFields)) !== []) {
            $this->guard->pause($automation, CashCowAutomation::PAUSE_MAPPING_BROKEN);

            return $this->finish($dispatch, CashCowOrderDispatch::STATUS_FAILED, 'mapping_broken');
        }

        if (! PlanPolicy::workspaceHasFeature($workspace, 'bulk_send')) {
            $this->guard->pause($automation, CashCowAutomation::PAUSE_PLAN);

            return $this->finish($dispatch, CashCowOrderDispatch::STATUS_FAILED, 'plan');
        }

        if ($this->filledOnStore($form, $fieldMap, $order)) {
            return $this->finish($dispatch, CashCowOrderDispatch::STATUS_COMPLETED_ON_STORE, null);
        }

        $actor = $this->actor($automation, $store, $workspace);

        if ($actor === null) {
            return $this->finish($dispatch, CashCowOrderDispatch::STATUS_FAILED, 'no_actor');
        }

        return $this->send($dispatch, $automation, $store, $workspace, $form, $order, $actor);
    }

    private function send(
        CashCowOrderDispatch $dispatch,
        CashCowAutomation $automation,
        CashCowStore $store,
        Workspace $workspace,
        Form $form,
        CashCowApiOrder $order,
        User $actor,
    ): string {
        $service = BulkSendService::make();
        $phone = $this->smsPhone($automation, $store, $workspace, $order, $dispatch);
        $bulk = $dispatch->bulk_send_id ? BulkSend::query()->find($dispatch->bulk_send_id) : null;

        try {
            if ($bulk === null) {
                $bulk = $service->prepare(
                    $form,
                    [[
                        'email' => $order->email,
                        'name' => $order->fullName(),
                        'phone' => $phone?->e164 ?? $order->phone,
                        'prefill' => CashCowOrderData::prefill((array) ($automation->field_map ?? []), $order),
                    ]],
                    trans('messages.cashcow.dispatch.batch_name', ['order' => $order->id, 'store' => $store->name ?: $store->cashcow_store_id]),
                    $actor,
                    $automation->mode === CashCowAutomation::MODE_SIGN ? (int) $automation->form_revision : (int) $form->definition_revision,
                    $automation->mode === CashCowAutomation::MODE_SIGN ? BulkSend::MODE_SIGN : BulkSend::MODE_FILL,
                    // A texted fill link never reads the address, so the row
                    // check must not hold the order back over one.
                    deliveryChannel: $phone !== null ? BulkSend::DELIVERY_SMS : null,
                );

                $bulk->forceFill([
                    'origin' => BulkSend::ORIGIN_CASHCOW,
                    'origin_context' => [
                        'store_name' => $store->name,
                        'store_email' => $store->owner_email,
                        'order_number' => (string) $order->id,
                    ],
                    'delivery_channel' => $phone !== null ? BulkSend::DELIVERY_SMS : 'email',
                ])->save();

                $dispatch->forceFill(['bulk_send_id' => $bulk->id])->save();
            }

            $bulk = $service->dispatch($actor, $bulk);
        } catch (PlanLimitException) {
            return $this->finish($dispatch, CashCowOrderDispatch::STATUS_FAILED, 'quota');
        } catch (BulkInviteCapReachedException) {
            return $this->retryOrFail($dispatch, 'invite_limit');
        } catch (AuthorizationException) {
            return $this->finish($dispatch, CashCowOrderDispatch::STATUS_FAILED, 'no_actor');
        } catch (FormRevisionException) {
            $this->guard->pause($automation, CashCowAutomation::PAUSE_FORM_CHANGED);

            return $this->finish($dispatch, CashCowOrderDispatch::STATUS_FAILED, 'form_changed');
        } catch (HttpExceptionInterface $exception) {
            $this->guard->pause($automation, CashCowAutomation::PAUSE_FORM_UNAVAILABLE);

            return $this->finish($dispatch, CashCowOrderDispatch::STATUS_FAILED, 'form_unavailable', $exception->getMessage());
        } catch (Throwable $exception) {
            report($exception);

            return $this->finish($dispatch, CashCowOrderDispatch::STATUS_FAILED, 'send_failed', $exception->getMessage());
        }

        /** @var BulkSendRecipient|null $recipient */
        $recipient = $bulk->recipients()->first();

        if ($recipient !== null && $recipient->status === BulkSendRecipient::STATUS_PENDING && $bulk->status === BulkSend::STATUS_PAUSED) {
            // The hourly invitation cap stopped the batch before this person:
            // nothing was sent, so trying again later is safe.
            return $this->retryOrFail($dispatch, 'invite_limit');
        }

        $dispatch->forceFill(['bulk_send_recipient_id' => $recipient?->id])->save();

        // Kept back by the row check (no usable address, say) or failed at
        // send: either way nobody was reached.
        if ($recipient === null || in_array($recipient->status, [BulkSendRecipient::STATUS_FAILED, BulkSendRecipient::STATUS_SKIPPED], true)) {
            return $this->finish($dispatch, CashCowOrderDispatch::STATUS_FAILED, 'send_failed', $recipient?->error);
        }

        Log::info('cashcow.dispatch.sent', [
            'dispatch_id' => $dispatch->id,
            'store_id' => $store->id,
            'order_id' => $order->id,
            'mode' => $automation->mode,
            'sms' => $phone !== null,
        ]);

        $dispatch->forceFill([
            'status' => CashCowOrderDispatch::STATUS_SENT,
            'reason' => null,
            'last_error' => null,
            'sent_at' => now(),
        ])->save();

        return self::OUTCOME_DONE;
    }

    private function freshOrder(CashCowStore $store, int $orderId): ?CashCowApiOrder
    {
        $result = $this->api->orders((string) $store->account_token, (int) $store->cashcow_store_id, [], $orderId);

        foreach ($result['orders'] as $order) {
            if ($order->id === $orderId) {
                return $order;
            }
        }

        return null;
    }

    private function formReady(CashCowAutomation $automation, Form $form, Workspace $workspace): bool
    {
        if ($form->trashed() || (int) $form->workspace_id !== (int) $workspace->id) {
            return false;
        }

        $blockers = BulkSendService::make()->blockersFor(
            $form,
            $automation->mode === CashCowAutomation::MODE_SIGN ? BulkSend::MODE_SIGN : BulkSend::MODE_FILL,
            1,
        );

        return $blockers === [];
    }

    /**
     * Whether the customer already answered this form for this order on the
     * store's thank-you page, where the loader fills the order number into the
     * field the rule maps it to.
     *
     * @param  array<string,string>  $fieldMap
     */
    private function filledOnStore(Form $form, array $fieldMap, CashCowApiOrder $order): bool
    {
        $fieldId = $fieldMap['order_id'] ?? null;

        if (! is_string($fieldId) || preg_match('/^[A-Za-z0-9_-]{1,64}$/', $fieldId) !== 1) {
            return false;
        }

        try {
            return FormSubmission::query()
                ->where('form_id', $form->id)
                ->where('created_at', '>=', ($order->orderedAt ?? now())->subDay())
                ->where('data->'.$fieldId, (string) $order->id)
                ->exists();
        } catch (Throwable) {
            return false;
        }
    }

    private function actor(CashCowAutomation $automation, CashCowStore $store, Workspace $workspace): ?User
    {
        $candidates = array_filter([
            $automation->created_by ? User::query()->find($automation->created_by) : null,
            $store->linked_by ? User::query()->find($store->linked_by) : null,
        ]);

        foreach ($candidates as $candidate) {
            if (Gate::forUser($candidate)->allows('update', $workspace)) {
                return $candidate;
            }
        }

        foreach ($workspace->owners()->get() as $owner) {
            if (Gate::forUser($owner)->allows('update', $workspace)) {
                return $owner;
            }
        }

        return null;
    }

    /**
     * The phone a fill invite may also text, once its consent is on record.
     *
     * Only when the rule asks for SMS, the store attested that its customers
     * agreed to service messages about their orders, and the plan includes
     * phone delivery. The consent is recorded per order with that attestation
     * as its source; an earlier opt-out still wins, because granting never
     * clears a suppression.
     */
    private function smsPhone(
        CashCowAutomation $automation,
        CashCowStore $store,
        Workspace $workspace,
        CashCowApiOrder $order,
        CashCowOrderDispatch $dispatch,
    ): ?PhoneNumber {
        if (! $automation->send_sms
            || $automation->mode !== CashCowAutomation::MODE_FILL
            || empty($store->sms_attestation)
            || ! PlanPolicy::workspaceHasFeature($workspace, 'phone_delivery')) {
            return null;
        }

        $phone = PhoneNumber::parse($order->phone);

        if (! $phone instanceof PhoneNumber || ! $phone->supportsChannel(OutboundMessage::CHANNEL_SMS)) {
            return null;
        }

        try {
            app(RecipientConsent::class)->grant(
                (int) $workspace->id,
                $phone,
                OutboundMessage::CHANNEL_SMS,
                sprintf('cashcow-attestation:store:%d:order:%d:dispatch:%d', (int) $store->cashcow_store_id, $order->id, $dispatch->id),
            );
        } catch (Throwable $exception) {
            report($exception);

            return null;
        }

        return $phone;
    }

    private function retryOrFail(CashCowOrderDispatch $dispatch, string $reason): string
    {
        $dispatch->refresh();

        if ($dispatch->attempts >= self::MAX_ATTEMPTS) {
            return $this->finish($dispatch, CashCowOrderDispatch::STATUS_FAILED, $reason);
        }

        $dispatch->forceFill([
            'status' => CashCowOrderDispatch::STATUS_QUEUED,
            'reason' => $reason,
        ])->save();

        return self::OUTCOME_RETRY;
    }

    private function finish(CashCowOrderDispatch $dispatch, string $status, ?string $reason, ?string $error = null): string
    {
        $dispatch->forceFill([
            'status' => $status,
            'reason' => $reason,
            'last_error' => $error === null ? null : mb_substr($error, 0, 500),
        ])->save();

        Log::info('cashcow.dispatch.'.$status, [
            'dispatch_id' => $dispatch->id,
            'reason' => $reason,
        ]);

        return self::OUTCOME_DONE;
    }
}
