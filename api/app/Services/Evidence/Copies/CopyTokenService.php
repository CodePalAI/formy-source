<?php

declare(strict_types=1);

namespace App\Services\Evidence\Copies;

use App\Models\Evidence\EvidenceDelivery;
use App\Models\Evidence\EvidenceRequest;
use App\Services\Evidence\Core\Base64Url;
use App\Services\Evidence\Core\Digest;
use Illuminate\Support\Str;

final class CopyTokenService
{
    public function issueSession(EvidenceRequest $request): string
    {
        return $this->create($request, 'session', now()->addHours((int) config('evidence.copy.session_hours', 24)));
    }

    public function issueEmail(EvidenceRequest $request, string $email, ?string $reissuedFrom, ?string $createdBy): string
    {
        return $this->create(
            $request,
            'email',
            now()->addDays((int) config('evidence.copy.email_days', 7)),
            $this->maskEmail($email),
            Digest::of(strtolower($email)),
            $reissuedFrom,
            $createdBy,
        );
    }

    public function resolve(string $token): ?EvidenceDelivery
    {
        return EvidenceDelivery::query()
            ->where('token_digest', Digest::of($token))
            ->whereNull('revoked_at')
            ->where(fn ($q) => $q->whereNull('expires_at')->orWhere('expires_at', '>', now()))
            ->first();
    }

    public function revokeAll(EvidenceRequest $request): int
    {
        return EvidenceDelivery::query()->where('evidence_request_id', $request->id)->whereNull('revoked_at')->update(['revoked_at' => now()]);
    }

    public function recordAccess(EvidenceDelivery $delivery): void
    {
        EvidenceDelivery::query()
            ->whereKey($delivery->getKey())
            ->increment('access_count', 1, ['last_accessed_at' => now()]);
    }

    private function create(EvidenceRequest $request, string $channel, $expiresAt, ?string $masked = null, ?string $recipientDigest = null, ?string $reissuedFrom = null, ?string $createdBy = null): string
    {
        $token = Base64Url::encode(random_bytes(32));
        $request->deliveries()->create([
            'id' => (string) Str::uuid7(),
            'channel' => $channel,
            'recipient_masked' => $masked,
            'recipient_digest' => $recipientDigest,
            'token_digest' => Digest::of($token),
            'expires_at' => $expiresAt,
            'reissued_from' => $reissuedFrom,
            'created_by' => $createdBy,
        ]);

        return $token;
    }

    private function maskEmail(string $email): string
    {
        [$local, $domain] = array_pad(explode('@', strtolower($email), 2), 2, '');
        return mb_substr($local, 0, 1) . '***@' . $domain;
    }
}
