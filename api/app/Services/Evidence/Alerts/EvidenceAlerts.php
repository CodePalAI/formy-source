<?php

declare(strict_types=1);

namespace App\Services\Evidence\Alerts;

use App\Mail\Evidence\Admin\EvidenceAdminAlertMail;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Mail;

final class EvidenceAlerts
{
    public function send(string $code, array $context): void
    {
        $recipients = array_values(array_filter(array_map('trim', (array) config('evidence.alert_emails', []))));
        if ($recipients === []) {
            return;
        }

        $scope = (string) ($context['scope_key'] ?? $context['request_id'] ?? $context['change_id'] ?? $context['hold_id'] ?? $context['key_id'] ?? $context['user_id'] ?? 'global');
        $lockKey = 'evidence:alert:' . sha1($code . '|' . $scope . '|' . now()->format('YmdH'));

        if (! Cache::add($lockKey, true, now()->addHour())) {
            return;
        }

        Mail::to($recipients)->queue(new EvidenceAdminAlertMail($code, $this->sanitize($context)));
    }

    private function sanitize(array $context): array
    {
        unset($context['note'], $context['message_he'], $context['message_en'], $context['customer_content'], $context['answers'], $context['email'], $context['name']);

        return $context;
    }
}
