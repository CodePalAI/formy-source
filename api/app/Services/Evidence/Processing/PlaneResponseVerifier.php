<?php

namespace App\Services\Evidence\Processing;

use App\Models\Evidence\EvidenceRequest;
use App\Services\Evidence\Core\Base64Url;
use App\Services\Evidence\Core\CanonicalJson;
use App\Services\Evidence\Core\Digest;
use App\Services\Evidence\Core\EvidenceSchema;
use App\Services\Evidence\Core\EvidenceTime;
use App\Services\Evidence\Trust\PinnedTrust;

final class PlaneResponseVerifier
{
    public const TYP_MANIFEST = 'formy-evidence-manifest+jws';
    public const TYP_COMPLETION = 'formy-evidence-completion+jws';
    public const TYP_DELIVERY = 'formy-evidence-delivery+jws';
    public const TYP_ROOT = 'formy-evidence-root+jws';

    public function __construct(private readonly PinnedTrust $trust)
    {
    }

    public function verifyManifestAttestation(string $attestation, string $manifestBytes): void
    {
        $verified = $this->trust->verify($attestation, self::TYP_MANIFEST);
        if (! hash_equals($manifestBytes, $verified->payloadBytes)) {
            throw ProcessingFailure::nonRetryable(ProcessingFailure::MANIFEST_VERIFICATION_FAILED, ['mismatch' => 'manifest_payload']);
        }
        EvidenceSchema::validate($verified->payload);
    }

    public function verifyReceipt(EvidenceRequest $request, string $receiptB64, string $expectedDigest, int $expectedBytes, string $expectedMediaType): array
    {
        $bytes = Base64Url::decode($receiptB64);
        $value = CanonicalJson::decodeCanonical($bytes);
        $receipt = method_exists($value, 'toArray') ? $value->toArray() : (array) $value;
        EvidenceSchema::validate($receipt);

        if (($receipt['request_id'] ?? null) !== $request->id || ($receipt['digest'] ?? null) !== $expectedDigest || (int) ($receipt['bytes'] ?? -1) !== $expectedBytes || ($receipt['media_type'] ?? null) !== $expectedMediaType) {
            throw ProcessingFailure::nonRetryable(ProcessingFailure::MANIFEST_VERIFICATION_FAILED, [
                'mismatch' => 'receipt',
                'request_id' => $request->id,
                'digest' => $expectedDigest,
            ]);
        }

        return [$receipt, Digest::of($bytes)];
    }

    public function verifyCompletion(EvidenceRequest $request, array $response, string $payloadBytes): array
    {
        $compact = (string) ($response['completion'] ?? '');
        $verified = $this->trust->verify($compact, self::TYP_COMPLETION);
        if (! hash_equals($payloadBytes, $verified->payloadBytes)) {
            throw ProcessingFailure::nonRetryable(ProcessingFailure::COMPLETION_VERIFICATION_FAILED, ['mismatch' => 'completion_payload']);
        }
        EvidenceSchema::validate($verified->payload);

        $header = $verified->header;
        $expected = [
            'formy_decision_id' => (string) ($response['decision_id'] ?? ''),
            'formy_epoch' => (int) ($response['epoch'] ?? -1),
            'formy_decided_at' => (string) ($response['decided_at'] ?? ''),
        ];
        foreach ($expected as $field => $value) {
            if (($header[$field] ?? null) !== $value) {
                throw ProcessingFailure::nonRetryable(ProcessingFailure::COMPLETION_VERIFICATION_FAILED, ['mismatch' => $field]);
            }
        }
        if ((int) $header['formy_epoch'] < (int) $request->epoch) {
            throw ProcessingFailure::nonRetryable(ProcessingFailure::COMPLETION_VERIFICATION_FAILED, ['mismatch' => 'formy_epoch']);
        }
        $decidedAt = EvidenceTime::parse((string) $header['formy_decided_at']);
        if ($decidedAt->getTimestamp() - now('UTC')->getTimestamp() > 300) {
            throw ProcessingFailure::nonRetryable(ProcessingFailure::COMPLETION_VERIFICATION_FAILED, ['mismatch' => 'formy_decided_at_future']);
        }

        $digest = Digest::of($compact);
        if (($response['completion_digest'] ?? null) !== $digest) {
            throw ProcessingFailure::nonRetryable(ProcessingFailure::COMPLETION_VERIFICATION_FAILED, ['mismatch' => 'completion_digest']);
        }

        return [
            'completion_jws' => $compact,
            'completion_digest' => $digest,
            'decision_id' => (string) $response['decision_id'],
            'decided_epoch' => (int) $response['epoch'],
            'inventory_date' => (string) $response['inventory_date'],
            'completed_at' => $decidedAt,
        ];
    }

    public function verifyDelivery(string $attestation, string $deliveryBytes): void
    {
        $verified = $this->trust->verify($attestation, self::TYP_DELIVERY);
        if (! hash_equals($deliveryBytes, $verified->payloadBytes)) {
            throw ProcessingFailure::nonRetryable(ProcessingFailure::DELIVERY_VERIFICATION_FAILED, ['mismatch' => 'delivery_payload']);
        }
        EvidenceSchema::validate($verified->payload);
    }
}
