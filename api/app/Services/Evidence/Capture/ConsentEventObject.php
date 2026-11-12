<?php

declare(strict_types=1);

namespace App\Services\Evidence\Capture;

use App\Models\Forms\FormSubmission;
use App\Models\Evidence\EvidenceRequest;
use App\Services\Evidence\Core\EvidenceTime;
use Carbon\CarbonImmutable;
use Illuminate\Support\Str;

final class ConsentEventObject
{
    public function build(EvidenceRequest $request, FormSubmission $submission, string $approvalDigest, array $lease, array $rawConsent): array
    {
        $evidence = (array) (($submission->meta ?? [])['signature_evidence'] ?? []);
        $identity = is_array($evidence['identity'] ?? null) ? $evidence['identity'] : [];
        $verification = ['channel' => 'none', 'email_masked' => null, 'verified_at' => null];
        if (($identity['method'] ?? null) === 'email_otp' && is_string($identity['email'] ?? null)) {
            $verification = [
                'channel' => 'email_otp',
                'email_masked' => $this->maskEmail($identity['email']),
                'verified_at' => EvidenceTime::format(CarbonImmutable::parse((string) ($identity['verified_at'] ?? $identity['issued_at'] ?? 'now'))),
            ];
        }
        $consent = is_array($evidence['consent'] ?? null) ? $evidence['consent'] : [];
        $acceptedAt = EvidenceTime::format(CarbonImmutable::parse((string) ($rawConsent['accepted_at'] ?? 'now')));

        return [
            'type' => 'formy.evidence.consent-event/v1',
            'environment' => (string) config('evidence.environment'),
            'request_id' => (string) $request->id,
            'event_id' => (string) Str::uuid7(),
            'action' => 'approve',
            'approval_input' => $approvalDigest,
            'participant' => ['ref' => 'p1', 'role' => 'signer'],
            'verification' => $verification,
            'consent' => [
                'disclosure_version' => (string) ($rawConsent['disclosure_version'] ?? 'he-v2'),
                'accepted' => true,
                'client_reported_at' => $acceptedAt,
            ],
            'capacity_acknowledged' => true,
            'platform_recorded_at' => EvidenceTime::format(now()),
            'capture' => ['lease_id' => (string) $lease['id'], 'epoch' => (int) $lease['epoch']],
            'context' => [
                'ip_address' => (string) ($consent['ip_address'] ?? ''),
                'user_agent' => (string) ($consent['user_agent'] ?? ''),
            ],
        ];
    }

    private function maskEmail(string $email): string
    {
        [$local, $domain] = array_pad(explode('@', strtolower($email), 2), 2, '');
        return mb_substr($local, 0, 1) . '***@' . $domain;
    }
}
