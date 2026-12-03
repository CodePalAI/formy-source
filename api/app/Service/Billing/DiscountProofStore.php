<?php

namespace App\Service\Billing;

use App\Exceptions\UploadSecurityException;
use App\Models\Billing\DiscountEligibilityRequest;
use App\Models\User;
use App\Service\AI\AiAttachmentStore;
use App\Service\Storage\UploadSecurityService;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * Where the proof behind a discount request lives, and for how long.
 *
 * A Registrar of Nonprofits confirmation or a student certificate is personal
 * data, so the file sits on the default disk (the private bucket in
 * production) under its own prefix, is never emailed or served directly, and
 * is deleted as soon as it has done its job: {@see self::purge()} runs on a
 * withdrawal, on account deletion, and from `billing:purge-discount-proofs`
 * once the retention window after the decision has passed.
 *
 * The stored object is named `proof.<ext>`, never after the upload: the
 * original name ("אישור לימודים - ישראל ישראלי.pdf") is personal data too and
 * only survives in a database column that the purge clears.
 */
class DiscountProofStore
{
    public const PREFIX = 'discount-proofs/';

    /** Sniffed type => stored extension. */
    public const ALLOWED_MIME_TYPES = [
        'application/pdf' => 'pdf',
        'image/jpeg' => 'jpg',
        'image/png' => 'png',
        'image/webp' => 'webp',
        'image/heic' => 'heic',
        'image/heif' => 'heif',
    ];

    public function __construct(private UploadSecurityService $uploadSecurity)
    {
    }

    /**
     * Store an uploaded proof and describe it for the request row.
     *
     * @return array{proof_path: string, proof_name: string, proof_mime: string, proof_size: int, proof_sha256: string}
     *
     * @throws UploadSecurityException when the contents are not a PDF or an image.
     */
    public function store(UploadedFile $file, User $user): array
    {
        // Sniffed rather than trusted: the validation rule read the extension.
        $inspection = $this->uploadSecurity->inspectUploadedFile($file);
        $extension = self::ALLOWED_MIME_TYPES[$inspection->mimeType] ?? null;
        if ($extension === null) {
            throw new UploadSecurityException('This file type is not allowed.');
        }

        $directory = self::PREFIX . $user->id . '/' . Str::uuid();
        $path = $file->storeAs($directory, 'proof.' . $extension);
        if (! is_string($path) || $path === '') {
            throw new \RuntimeException('Could not store the discount proof.');
        }

        return [
            'proof_path' => $path,
            'proof_name' => AiAttachmentStore::safeName($file->getClientOriginalName()),
            'proof_mime' => $inspection->mimeType,
            'proof_size' => (int) $file->getSize(),
            'proof_sha256' => hash_file('sha256', $file->getPathname()),
        ];
    }

    /** Delete a file stored by {@see self::store()} that never reached a row. */
    public function discard(string $path): void
    {
        if (! self::isProofPath($path)) {
            return;
        }

        try {
            Storage::deleteDirectory(dirname($path));
        } catch (\Throwable $exception) {
            report($exception);
        }
    }

    /**
     * Delete the request's proof and clear what described it. The hash stays:
     * it identifies no one by itself, and it is what tells a reviewer that the
     * same certificate arrived from another account.
     *
     * Returns false when the file could not be deleted, leaving the row as it
     * was so the next run of the purge tries again.
     */
    public function purge(DiscountEligibilityRequest $request): bool
    {
        if ($request->proof_purged_at !== null) {
            return true;
        }

        $path = (string) $request->proof_path;
        if ($path !== '' && self::isProofPath($path)) {
            try {
                Storage::delete($path);
                Storage::deleteDirectory(dirname($path));
            } catch (\Throwable $exception) {
                report($exception);
                Log::warning('Discount proof deletion failed; will retry.', [
                    'discount_request_id' => $request->id,
                ]);

                return false;
            }

            if (Storage::exists($path)) {
                return false;
            }
        }

        $request->forceFill([
            'proof_path' => null,
            'proof_name' => null,
            'proof_purged_at' => now(),
        ])->save();

        return true;
    }

    /**
     * Delete every proof an account ever sent, and its requests, for account
     * deletion. The rows would also go with the user through the foreign key;
     * they are deleted here so that holds on every driver. The files have to
     * be removed by hand, and the user's whole prefix is swept once the
     * deletion has committed in case one of them failed.
     */
    public function eraseUser(int $userId): void
    {
        DiscountEligibilityRequest::query()
            ->where('user_id', $userId)
            ->whereNotNull('proof_path')
            ->whereNull('proof_purged_at')
            ->get()
            ->each(fn (DiscountEligibilityRequest $request) => $this->purge($request));

        DiscountEligibilityRequest::query()->where('user_id', $userId)->delete();

        \Illuminate\Support\Facades\DB::afterCommit(function () use ($userId): void {
            try {
                Storage::deleteDirectory(self::PREFIX . $userId);
            } catch (\Throwable $exception) {
                report($exception);
            }
        });
    }

    public function exists(DiscountEligibilityRequest $request): bool
    {
        return $request->hasProof()
            && self::isProofPath((string) $request->proof_path)
            && Storage::exists((string) $request->proof_path);
    }

    public static function isProofPath(string $path): bool
    {
        return str_starts_with($path, self::PREFIX) && ! str_contains($path, '..');
    }
}
