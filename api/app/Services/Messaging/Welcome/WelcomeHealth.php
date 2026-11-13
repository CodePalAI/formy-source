<?php

namespace App\Services\Messaging\Welcome;

use App\Models\Messaging\MessagingDeliveryEvent;
use App\Models\Messaging\WhatsappWelcomeSend;
use App\Services\Messaging\MessageDispatcher;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

/**
 * The health strip on the admin screen: is the welcome actually going out,
 * what is missing if not, and what happened over the last week.
 *
 * Local configuration only, like `formy:messaging-status`: a green template
 * check means a name is configured, not that Meta approved it. The last
 * template error is what says Meta disagrees.
 */
final class WelcomeHealth
{
    public function __construct(private readonly WelcomeSettings $settings)
    {
    }

    /** @return array<string, mixed> */
    public function readiness(): array
    {
        try {
            $dispatcher = MessageDispatcher::make();
            $senderReady = $dispatcher->whatsappSenderReady();
            $laneReady = $dispatcher->accountWelcomeReady();
            $smsReady = $dispatcher->accountWelcomeSmsReady();
        } catch (InvalidArgumentException) {
            $senderReady = false;
            $laneReady = false;
            $smsReady = false;
        }

        $template = config('messaging.meta.welcome_template');
        $templateConfigured = is_string($template) && preg_match('/\A[a-z0-9_]{1,512}\z/', $template) === 1;
        $lastCallback = MessagingDeliveryEvent::query()->max('created_at');
        $lastError = WhatsappWelcomeSend::query()
            ->where('status', WhatsappWelcomeSend::STATUS_FAILED)
            ->whereNotNull('error_code')
            ->where('updated_at', '>=', now()->subDays(30))
            ->latest('updated_at')
            ->first(['error_code', 'skip_reason', 'updated_at']);

        return [
            'mode' => $this->settings->mode(),
            'live' => $this->settings->live() && $laneReady,
            'checks' => [
                ['key' => 'template', 'ok' => $templateConfigured, 'detail' => $templateConfigured ? $template : null],
                ['key' => 'sender', 'ok' => $senderReady, 'detail' => null],
                ['key' => 'webhook', 'ok' => filled(config('messaging.meta.app_secret')) && filled(config('messaging.meta.verify_token')),
                    'detail' => $lastCallback === null ? null : \Illuminate\Support\Carbon::parse($lastCallback)->toIso8601String()],
            ],
            // Optional, so never one of the checks the welcome waits on: the
            // fallback is the operator's switch and Micropay being ready.
            'sms' => ['enabled' => $this->settings->smsFallback(), 'ready' => $smsReady],
            'last_error' => $lastError === null ? null : [
                'code' => $lastError->error_code,
                'reason' => $lastError->skip_reason,
                'at' => $lastError->updated_at?->toIso8601String(),
            ],
        ];
    }

    /**
     * Welcomes queued over the window and what became of them. Delivered and
     * read come from the ledger, so a row counts once in `sent` and again in
     * `delivered` when Meta confirms the handset got it.
     *
     * @return array<string, int>
     */
    public function counts(int $days = 7): array
    {
        $since = now()->subDays($days);
        $byStatus = WhatsappWelcomeSend::query()
            ->where('kind', WhatsappWelcomeSend::KIND_WELCOME)
            ->where('created_at', '>=', $since)
            ->groupBy('status')
            ->select('status', DB::raw('count(*) as aggregate'))
            ->pluck('aggregate', 'status');

        $delivery = WhatsappWelcomeSend::query()
            ->where('whatsapp_welcome_sends.kind', WhatsappWelcomeSend::KIND_WELCOME)
            ->where('whatsapp_welcome_sends.created_at', '>=', $since)
            ->join('messaging_deliveries', 'messaging_deliveries.id', '=', 'whatsapp_welcome_sends.messaging_delivery_id')
            ->selectRaw('sum(case when messaging_deliveries.delivered_at is not null or messaging_deliveries.read_at is not null then 1 else 0 end) as delivered')
            ->selectRaw('sum(case when messaging_deliveries.read_at is not null then 1 else 0 end) as read_count')
            ->first();

        $smsSent = WhatsappWelcomeSend::query()
            ->where('kind', WhatsappWelcomeSend::KIND_WELCOME)
            ->where('created_at', '>=', $since)
            ->where('sms_status', WhatsappWelcomeSend::STATUS_SENT)
            ->count();

        return [
            'queued' => (int) ($byStatus[WhatsappWelcomeSend::STATUS_PENDING] ?? 0) + (int) ($byStatus[WhatsappWelcomeSend::STATUS_SENDING] ?? 0),
            'sent' => (int) ($byStatus[WhatsappWelcomeSend::STATUS_SENT] ?? 0),
            'delivered' => (int) ($delivery?->delivered ?? 0),
            'read' => (int) ($delivery?->read_count ?? 0),
            'failed' => (int) ($byStatus[WhatsappWelcomeSend::STATUS_FAILED] ?? 0),
            'skipped' => (int) ($byStatus[WhatsappWelcomeSend::STATUS_SKIPPED] ?? 0),
            // A welcome that reached the person by SMS also counts in `failed`,
            // for the WhatsApp attempt that found no WhatsApp.
            'sms_sent' => $smsSent,
        ];
    }
}
