<?php

declare(strict_types=1);

namespace App\Services\AnnualReport;

use App\Mail\AnnualReport\AnnualReportInvitationMail;
use App\Models\AnnualReport\AnnualReportEvent;
use App\Models\AnnualReport\AnnualReportRequest;
use App\Services\Messaging\MessageDispatcher;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Throwable;

/**
 * The message that tells the client a report is waiting (2.2.3).
 *
 * It goes to the contact details the representative gave (2.2.1): always by
 * email, and also by SMS when the representative chose SMS for a client who
 * agreed to it. It carries a link and nothing else: no code, no document, no
 * file name. The one-time code is a separate message the client asks for on
 * the page.
 *
 * A failed delivery never undoes the request: it is recorded in the event log
 * and the representative can send again.
 */
final class AnnualReportInvitation
{
    public function __construct(private readonly AnnualReportEventLog $log)
    {
    }

    /**
     * @param  array{ip:?string,user_agent:?string}  $context
     */
    public function send(AnnualReportRequest $request, string $token, array $context, int $userId, bool $resent): void
    {
        $request->loadMissing(['creator', 'workspace']);
        $url = front_url('/annual-report/' . $token);
        $sender = self::senderName($request);
        $office = self::officeName($request);

        $emailQueued = true;
        try {
            Mail::to($request->client_email)->send(new AnnualReportInvitationMail($request, $url, $sender, $office));
        } catch (Throwable $exception) {
            $emailQueued = false;
            Log::error('annual_report.invitation.email_failed', [
                'annual_report_request_id' => $request->id,
                'exception' => $exception::class,
            ]);
        }

        $sms = 'not_requested';
        if ($request->delivery_channel === AnnualReportRequest::CHANNEL_SMS) {
            $sms = $this->sendSms($request, $url, $sender);
        }

        $this->log->append(
            $request,
            $resent ? 'invitation_resent' : 'invitation_sent',
            AnnualReportEvent::ACTOR_REPRESENTATIVE,
            [...$context, 'user_id' => $userId],
            [
                'email' => AnnualReportRequests::maskEmail($request->client_email),
                'email_queued' => $emailQueued,
                'sms' => $sms,
                'phone' => $request->delivery_channel === AnnualReportRequest::CHANNEL_SMS
                    ? AnnualReportRequests::maskPhone($request->client_phone)
                    : null,
                'expires_at' => $request->expires_at?->toIso8601String(),
            ],
        );
    }

    /** The representative who sent the current link, as the client sees them. */
    public static function senderName(AnnualReportRequest $request): string
    {
        $name = trim((string) ($request->sender()['name'] ?? ''));

        return $name !== '' ? $name : (string) config('app.name');
    }

    public static function officeName(AnnualReportRequest $request): string
    {
        $name = trim((string) ($request->workspace?->name ?? ''));

        return $name !== '' ? $name : self::senderName($request);
    }

    private function sendSms(AnnualReportRequest $request, string $url, string $sender): string
    {
        $phone = PhoneNumber::parse((string) $request->client_phone);
        if (! $phone instanceof PhoneNumber || ! $phone->supportsChannel(OutboundMessage::CHANNEL_SMS)) {
            return 'invalid_phone';
        }

        try {
            $result = MessageDispatcher::make()->send(new OutboundMessage(
                to: $phone,
                channel: OutboundMessage::CHANNEL_SMS,
                body: trans('annual_report.sms.invitation', ['sender' => $sender, 'link' => $url], 'he'),
                purpose: OutboundMessage::PURPOSE_INVITATION,
                expiresAt: $request->expires_at?->toImmutable(),
                // Never the number and never the link: this is written to logs.
                context: ['annual_report_request_id' => $request->id],
            ), (int) $request->workspace_id);
        } catch (Throwable $exception) {
            Log::error('annual_report.invitation.sms_threw', [
                'annual_report_request_id' => $request->id,
                'exception' => $exception::class,
            ]);

            return 'failed';
        }

        return $result->accepted ? 'sent' : 'failed:' . ($result->errorCode ?? 'unknown');
    }
}
