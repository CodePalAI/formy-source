<?php

namespace App\Service\Employees;

use App\Mail\Employees\EmployeeInvitationMail;
use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeSettings;
use App\Services\Messaging\MessageDispatcher;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\RecipientConsent;
use Carbon\CarbonInterface;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Throwable;

/**
 * Brings the hire to their portal: the invitation, a reminder or a request to
 * fix one document, by SMS (the workspace's messaging, with its consent and
 * opt-out rules), email, a WhatsApp deep link (sending WhatsApp is not
 * provisioned, so HR sends it from their own phone), or a link HR copies.
 *
 * A message carries only the hire's first name, the organisation's name and
 * the link. Logs carry the case id and the channel, never the number, the
 * address or the link.
 */
class EmployeeMessenger
{
    public const CHANNELS = ['sms', 'email', 'whatsapp', 'copy'];

    public const PURPOSE_INVITE = 'invite';
    public const PURPOSE_REMINDER = 'reminder';
    public const PURPOSE_FIX = 'fix';

    public const TEMPLATE_KEYS = ['invite_sms', 'invite_email_subject', 'invite_email_body', 'reminder_sms', 'fix_sms'];

    public const PLACEHOLDER_NAME = '{שם}';
    public const PLACEHOLDER_ORG = '{ארגון}';
    public const PLACEHOLDER_LINK = '{קישור}';

    /** Every template, with the Hebrew default where the workspace has none. */
    public static function templates(EmployeeSettings $settings): array
    {
        $saved = is_array($settings->message_templates) ? $settings->message_templates : [];
        $out = [];
        foreach (self::TEMPLATE_KEYS as $key) {
            $value = is_string($saved[$key] ?? null) ? trim($saved[$key]) : '';
            $out[$key] = $value !== '' ? $value : (string) trans('employees.templates.' . $key);
        }

        return $out;
    }

    /** Removes any `{…}` placeholder other than the three known ones. */
    public static function sanitizeTemplate(string $template): string
    {
        $allowed = [self::PLACEHOLDER_NAME, self::PLACEHOLDER_ORG, self::PLACEHOLDER_LINK];
        $clean = preg_replace_callback('/\{[^{}\n]{0,40}\}/u', fn (array $m) => in_array($m[0], $allowed, true) ? $m[0] : '', $template) ?? $template;

        return trim(preg_replace('/[ \t]{2,}/u', ' ', $clean) ?? $clean);
    }

    public static function render(string $template, string $firstName, string $org, string $url): string
    {
        return strtr($template, [
            self::PLACEHOLDER_NAME => $firstName,
            self::PLACEHOLDER_ORG => $org,
            self::PLACEHOLDER_LINK => $url,
        ]);
    }

    /**
     * Why the file cannot be sent on this channel (`no_phone`, `no_email`),
     * or null when it can.
     */
    public static function missingContact(EmployeeCase $case, string $channel): ?string
    {
        return match ($channel) {
            'sms', 'whatsapp' => blank($case->phone) ? 'no_phone' : null,
            'email' => blank($case->email) ? 'no_email' : null,
            default => null,
        };
    }

    /** The channel a reminder goes out on when HR does not pick one. */
    public static function defaultChannel(EmployeeCase $case): string
    {
        $last = $case->links()->whereIn('channel', ['sms', 'email', 'whatsapp'])->orderByDesc('id')->value('channel');
        if (is_string($last) && self::missingContact($case, $last) === null) {
            return $last;
        }

        return match (true) {
            ! blank($case->phone) => 'sms',
            ! blank($case->email) => 'email',
            default => 'copy',
        };
    }

    /**
     * Delivers the link. Returns `{status: sent|link|failed, whatsapp_url?, reason?}`;
     * on failure HR still has the URL to copy.
     */
    public function deliver(EmployeeCase $case, string $channel, string $url, string $purpose, ?CarbonInterface $expiresAt = null): array
    {
        $case->loadMissing(['workspace', 'owner', 'creator']);
        $settings = EmployeeSettings::forWorkspace($case->workspace_id);
        $templates = self::templates($settings);
        $org = CasePresenter::orgName($case->workspace, $settings);
        $firstName = $case->firstName();

        $text = self::render(match ($purpose) {
            self::PURPOSE_REMINDER => $templates['reminder_sms'],
            self::PURPOSE_FIX => $templates['fix_sms'],
            default => $templates['invite_sms'],
        }, $firstName, $org, $url);

        // A sample hire's phone and address are made up: nothing is sent.
        if ($case->is_sample && in_array($channel, ['sms', 'email'], true)) {
            return self::failed('sample');
        }

        return match ($channel) {
            'sms' => $this->sms($case, $text, $expiresAt),
            'email' => $this->email($case, $templates, $purpose, $firstName, $org, $url, $expiresAt),
            'whatsapp' => ['status' => 'link', 'whatsapp_url' => self::whatsappUrl($case->phone, $text)],
            default => ['status' => 'link'],
        };
    }

    public static function whatsappUrl(?string $phone, string $text): string
    {
        $parsed = PhoneNumber::parse((string) $phone, 'IL');
        $digits = $parsed ? ltrim($parsed->e164, '+') : '';

        return 'https://wa.me/' . $digits . '?text=' . rawurlencode($text);
    }

    private function sms(EmployeeCase $case, string $text, ?CarbonInterface $expiresAt): array
    {
        $phone = PhoneNumber::parse((string) $case->phone, 'IL');
        if ($phone === null || ! $phone->supportsChannel(OutboundMessage::CHANNEL_SMS)) {
            return self::failed('phone_not_mobile');
        }

        $workspaceId = (int) $case->workspace_id;
        $dispatcher = MessageDispatcher::make();
        if (! $dispatcher->canDeliver(OutboundMessage::CHANNEL_SMS, $workspaceId)) {
            return self::failed('sms_unavailable');
        }

        try {
            // HR entered the number the hire gave their employer for exactly
            // this; an opt-out (STOP) still wins, as everywhere else.
            app(RecipientConsent::class)->grant($workspaceId, $phone, OutboundMessage::CHANNEL_SMS, 'employee_onboarding:case:' . $case->id);

            $result = $dispatcher->send(new OutboundMessage(
                to: $phone,
                channel: OutboundMessage::CHANNEL_SMS,
                body: $text,
                context: ['employee_case_id' => $case->id],
                purpose: OutboundMessage::PURPOSE_INVITATION,
                expiresAt: $expiresAt?->toDateTimeImmutable(),
            ), $workspaceId);
        } catch (Throwable $e) {
            Log::warning('employees.send.sms_threw', ['employee_case_id' => $case->id, 'exception' => $e::class]);

            return self::failed('sms_failed');
        }

        if (! $result->accepted) {
            Log::info('employees.send.sms_refused', ['employee_case_id' => $case->id, 'error_code' => $result->errorCode]);

            return self::failed('sms_failed');
        }

        return ['status' => 'sent'];
    }

    private function email(EmployeeCase $case, array $templates, string $purpose, string $firstName, string $org, string $url, ?CarbonInterface $expiresAt): array
    {
        $address = trim((string) $case->email);
        if ($address === '' || ! filter_var($address, FILTER_VALIDATE_EMAIL)) {
            return self::failed('no_email');
        }

        $subject = self::render($templates['invite_email_subject'], $firstName, $org, '');
        $body = $purpose === self::PURPOSE_FIX
            ? self::render($templates['fix_sms'], $firstName, $org, self::PLACEHOLDER_LINK)
            : self::render($templates['invite_email_body'], $firstName, $org, self::PLACEHOLDER_LINK);
        if ($purpose === self::PURPOSE_REMINDER) {
            $subject = trans('employees.mail.reminder_subject', ['subject' => $subject]);
            $body = self::render($templates['reminder_sms'], $firstName, $org, self::PLACEHOLDER_LINK) . "\n\n" . $body;
        } elseif ($purpose === self::PURPOSE_FIX) {
            $subject = trans('employees.mail.fix_subject', ['org' => $org]);
        }

        // The link is the button: a paragraph that is only the link becomes
        // the button, and a link inside a sentence is shown as the address.
        $paragraphs = [];
        foreach (preg_split('/\n{2,}/u', str_replace("\r\n", "\n", $body)) ?: [] as $paragraph) {
            $paragraph = trim($paragraph);
            if ($paragraph === '' || $paragraph === self::PLACEHOLDER_LINK) {
                continue;
            }
            $paragraph = trim(str_replace(self::PLACEHOLDER_LINK, $url, $paragraph), " \t:");
            if ($paragraph !== '') {
                $paragraphs[] = $paragraph;
            }
        }

        $replyTo = $case->owner?->email ?? $case->creator?->email;

        try {
            Mail::to($address)->queue(new EmployeeInvitationMail(
                mailSubject: trim($subject),
                paragraphs: $paragraphs,
                portalUrl: $url,
                orgName: $org,
                expiresOn: $expiresAt?->copy()->setTimezone(config('app.timezone'))->format('d/m/Y'),
                replyToEmail: is_string($replyTo) && $replyTo !== '' ? $replyTo : null,
            ));
        } catch (Throwable $e) {
            Log::warning('employees.send.email_threw', ['employee_case_id' => $case->id, 'exception' => $e::class]);

            return self::failed('email_failed');
        }

        return ['status' => 'sent'];
    }

    private static function failed(string $code): array
    {
        return ['status' => 'failed', 'reason' => (string) trans('employees.send.' . $code), 'reason_code' => $code];
    }
}
