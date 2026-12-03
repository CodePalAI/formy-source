<?php

declare(strict_types=1);

namespace App\Service\Forms;

/**
 * Turn a stored integration failure `reason` into something an owner can act on.
 *
 * The alert email used to say only "delivery failed", which made a rejected
 * sender address, an oversized attachment and an unreachable webhook look
 * identical — owners had nothing to go on and had to open a support ticket.
 *
 * The raw reason is a vendor string ("Message length is more than 10485760
 * bytes long: '15829465'"), so we lead with plain-language guidance and keep
 * the original text as secondary technical detail for support.
 */
final class IntegrationFailureExplainer
{
    /**
     * Substring → translation-key suffix. Ordered: first match wins, so more
     * specific patterns must precede general ones.
     *
     * @var array<string,string>
     */
    private const PATTERNS = [
        'message length is more than' => 'attachment_too_large',
        'exceeds the limit' => 'attachment_too_large',
        'email address is not verified' => 'sender_not_verified',
        'address not verified' => 'sender_not_verified',
        'not authorized to perform' => 'sender_not_verified',
        'recipient address rejected' => 'recipient_rejected',
        'does not exist' => 'recipient_rejected',
        'invalid email address' => 'recipient_rejected',
        'account is on a suppression list' => 'recipient_suppressed',
        'maximum sending rate' => 'rate_limited',
        'throttl' => 'rate_limited',
        'daily message quota' => 'rate_limited',
        'could not resolve host' => 'endpoint_unreachable',
        'connection refused' => 'endpoint_unreachable',
        // cURL reports "Operation timed out", Symfony reports "timeout".
        'timed out' => 'endpoint_unreachable',
        'timeout' => 'endpoint_unreachable',
        'ssl certificate' => 'endpoint_unreachable',
    ];

    /**
     * @return array{summary:string, detail:?string}
     */
    public function explain(?string $reason): array
    {
        $reason = is_string($reason) ? trim($reason) : '';

        if ($reason === '') {
            return [
                'summary' => trans('messages.integration.failure.generic'),
                'detail' => null,
            ];
        }

        $haystack = mb_strtolower($reason);

        foreach (self::PATTERNS as $needle => $key) {
            if (str_contains($haystack, $needle)) {
                return [
                    'summary' => trans('messages.integration.failure.' . $key),
                    'detail' => $reason,
                ];
            }
        }

        return [
            'summary' => trans('messages.integration.failure.generic'),
            'detail' => $reason,
        ];
    }
}
