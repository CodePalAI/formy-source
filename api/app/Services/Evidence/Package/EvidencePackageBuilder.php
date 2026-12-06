<?php

namespace App\Services\Evidence\Package;

use App\Models\Evidence\EvidenceRequest;
use App\Services\Evidence\Core\Base64Url;
use App\Services\Evidence\Core\CanonicalJson;
use App\Services\Evidence\Core\Digest;
use App\Services\Evidence\Plane\PlaneObjectReader;
use App\Services\Evidence\Processing\EvidenceObjectRoles;
use Illuminate\Support\Facades\Storage;
use ZipArchive;

final class EvidencePackageBuilder
{
    public function __construct(private readonly PlaneObjectReader $reader)
    {
    }

    public function build(EvidenceRequest $request): EvidencePackage
    {
        $request->refresh();
        if ($request->status !== EvidenceRequest::STATUS_COMPLETED || $request->completion_jws === null) {
            throw new PackageUnavailable('Evidence package is unavailable before completion.');
        }
        if ($request->access_revoked_at !== null) {
            throw new PackageUnavailable('Evidence access was revoked.');
        }

        $request->loadMissing('objects');
        $disk = (string) config('evidence.storage_disk', 'local');
        $prefix = substr(Digest::hexOf($request->completion_digest), 0, 16);
        $path = "evidence/packages/{$request->id}-{$prefix}.zip";
        $markerPath = $path.'.fingerprint.json';
        $fingerprint = Digest::of(CanonicalJson::encode([
            'completion' => $request->completion_digest,
            'delivery' => $request->delivery_attestation,
            'proof' => $request->inventory_proof,
            'objects' => $request->objects->map(fn ($object) => [$object->role, $object->digest, $object->bytes, $object->receipt_digest])->values()->all(),
        ]));

        if (Storage::disk($disk)->exists($path) && Storage::disk($disk)->exists($markerPath)) {
            $marker = json_decode(Storage::disk($disk)->get($markerPath), true);
            if (is_array($marker) && ($marker['fingerprint'] ?? null) === $fingerprint && is_string($marker['digest'] ?? null) && is_int($marker['bytes'] ?? null)) {
                return new EvidencePackage($disk, $path, "formy-evidence-{$request->completion_id}.zip", $marker['bytes'], $marker['digest']);
            }
        }

        $tmp = $this->temporaryPath();
        try {
            $zip = new ZipArchive();
            if ($zip->open($tmp, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
                throw new PackageUnavailable('Could not create evidence package.');
            }
            $timestamp = optional($request->completed_at)->getTimestamp() ?? 0;
            $add = function (string $name, string $contents) use ($zip, $timestamp): void {
                $zip->addFromString($name, $contents);
                $zip->setMtimeName($name, $timestamp);
            };

            $add('README.txt', $this->readme());
            $add('package.json', CanonicalJson::encode([
                'type' => 'formy.evidence.package/v1',
                'request_id' => $request->id,
                'completion_id' => $request->completion_id,
                'completion_digest' => $request->completion_digest,
                'environment' => $request->environment,
            ]));
            $add('completion.jws', (string) $request->completion_jws);
            $add('manifest.jws', (string) ($request->manifest_attestation['attestation'] ?? ''));

            foreach ($this->receiptBytes($request) as $receiptDigest => $bytes) {
                $add('receipts/'.Digest::hexOf($receiptDigest).'.json', $bytes);
            }

            $hasDelivery = is_array($request->delivery_attestation) && is_string($request->delivery_attestation['attestation'] ?? null);
            foreach ($request->objects->sortBy(fn ($object) => $object->role.'|'.$object->digest)->values() as $object) {
                // The certificate is post-completion material. Until the signed delivery manifest
                // covers it, a verifier cannot vouch for it, so it stays out of the package.
                if ($object->role === 'certificate' && ! $hasDelivery) {
                    continue;
                }
                $entry = $object->role === 'certificate'
                    ? 'certificate.pdf'
                    : 'objects/'.Digest::hexOf($object->digest).'.'.EvidenceObjectRoles::extension($object->media_type);
                $add($entry, $this->objectBytes($request, $object));
            }

            if ($hasDelivery) {
                $add('delivery.jws', $request->delivery_attestation['attestation']);
            }
            // A proof without its signed root, or the reverse, fails offline verification.
            if (is_array($request->inventory_proof) && isset($request->inventory_proof['proof']) && is_string($request->inventory_proof['root'] ?? null)) {
                $add('inventory/proof.json', CanonicalJson::encode($request->inventory_proof['proof']));
                $add('inventory/root.jws', $request->inventory_proof['root']);
            }
            $zip->close();

            $digest = Digest::of(file_get_contents($tmp) ?: '');
            $bytes = filesize($tmp) ?: 0;
            $handle = fopen($tmp, 'rb');
            if ($handle === false) {
                throw new PackageUnavailable('Could not read evidence package.');
            }
            try {
                Storage::disk($disk)->writeStream($path, $handle);
            } finally {
                fclose($handle);
            }
            Storage::disk($disk)->put($markerPath, json_encode(['fingerprint' => $fingerprint, 'digest' => $digest, 'bytes' => $bytes], JSON_THROW_ON_ERROR));

            return new EvidencePackage($disk, $path, "formy-evidence-{$request->completion_id}.zip", $bytes, $digest);
        } finally {
            if (is_file($tmp)) {
                unlink($tmp);
            }
        }
    }

    private function objectBytes(EvidenceRequest $request, $object): string
    {
        if (Storage::disk($object->disk)->exists($object->path)) {
            $bytes = Storage::disk($object->disk)->get($object->path);
            if (Digest::of($bytes) === $object->digest) {
                return $bytes;
            }
        }

        return $this->reader->read($request->id, $object->digest);
    }

    /** @return array<string, string> */
    private function receiptBytes(EvidenceRequest $request): array
    {
        $receipts = [];
        foreach (($request->manifest_attestation['receipts'] ?? []) as $encoded) {
            if (is_string($encoded)) {
                $bytes = Base64Url::decode($encoded);
                $receipts[Digest::of($bytes)] = $bytes;
            }
        }
        foreach (($request->delivery_attestation['receipts'] ?? []) as $encoded) {
            if (is_string($encoded)) {
                $bytes = Base64Url::decode($encoded);
                $receipts[Digest::of($bytes)] = $bytes;
            }
        }

        ksort($receipts);

        return $receipts;
    }

    private function temporaryPath(): string
    {
        $dir = storage_path('app/evidence/package-tmp');
        // Another process (a queue worker, a parallel test) may create it
        // between the check and the mkdir; only a directory that still
        // does not exist is a failure.
        if (! is_dir($dir) && ! @mkdir($dir, 0775, true) && ! is_dir($dir)) {
            throw new PackageUnavailable('Could not create the evidence package scratch directory.');
        }
        $path = tempnam($dir, 'formy-evidence-');
        if ($path === false) {
            throw new PackageUnavailable('Could not allocate evidence package scratch file.');
        }

        return $path;
    }

    private function readme(): string
    {
        return implode("\n", [
            'תיעוד מוגן / Protected evidence',
            '',
            'ניתן לבדוק ללא חיבור לרשת שהתיעוד לא השתנה מאז ש-Formy חתמה עליו.',
            "This package can be checked offline to show the evidence has not changed since Formy sealed it.",
            'Use completion.jws and the pinned Formy trust bundle as the authoritative verification inputs.',
            '',
        ]);
    }
}
