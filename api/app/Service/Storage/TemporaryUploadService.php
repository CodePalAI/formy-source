<?php

namespace App\Service\Storage;

use App\Exceptions\PlanLimitException;
use App\Exceptions\UploadSecurityException;
use App\Http\Requests\UploadAssetRequest;
use App\Models\Forms\Form;
use App\Rules\StorageFile;
use App\Service\Plans\PlanPolicy;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use RuntimeException;

class TemporaryUploadService
{
    public function __construct(
        private UploadSecurityService $security,
        private ImageMetadataStripper $metadata = new ImageMetadataStripper(),
    ) {
    }

    public static function usesDirectUploads(): bool
    {
        return config('filesystems.default') === 's3'
            && (config('filesystems.disks.s3.use_post_uploads')
                ?? !filled(config('filesystems.disks.s3.endpoint')));
    }

    public function token(string $uuid, string $fileName, int $size, ?Form $form, ?array $field, ?int $submissionId = null): string
    {
        return Crypt::encryptString(json_encode([
            'uuid' => $uuid,
            'file_name' => $fileName,
            'size' => $size,
            'form_id' => $form?->id,
            'workspace_id' => $form?->workspace_id,
            'field_id' => $field['id'] ?? null,
            'submission_id' => $submissionId,
            'expires_at' => now()->addMinutes((int) config('vapor.signed_storage_url_expires_after', 5))->timestamp,
        ], JSON_THROW_ON_ERROR));
    }

    public function maxSize(?Form $form, ?array $field): int
    {
        return $form && $field
            ? StorageFile::maxSizeForField($form, $field)
            : UploadAssetRequest::FORM_ASSET_MAX_SIZE;
    }

    public function assertSizeAndQuota(int $size, ?Form $form, ?array $field): void
    {
        if ($form && !$form->hasFeature('file_upload')) {
            throw ValidationException::withMessages(['file' => [trans('messages.form.invalid_file')]]);
        }

        if ($size > $this->maxSize($form, $field)) {
            throw ValidationException::withMessages(['file' => [trans('messages.form.file_too_large')]]);
        }

        if ($form) {
            PlanPolicy::assertCanStoreFile($form->workspace, $size);
        }
    }

    public function store(UploadedFile $file, ?Form $form = null, ?array $field = null): array
    {
        $this->assertSizeAndQuota($file->getSize(), $form, $field);

        try {
            $inspection = $this->security->inspectUploadedFile($file);
        } catch (UploadSecurityException) {
            throw ValidationException::withMessages(['file' => [trans('messages.form.invalid_file')]]);
        }
        $this->assertFileTypes($inspection, $file->getClientOriginalName(), $form, $field);

        $uuid = (string) Str::uuid();
        $path = FileUploadPathService::getTmpFileUploadPath($uuid, $form, $field['id'] ?? null);
        $stored = match (true) {
            $inspection->isSvg => Storage::put($path, $inspection->sanitizedContents),
            ImageMetadataStripper::handles($inspection->mimeType) => Storage::put(
                $path,
                $this->metadata->strip((string) file_get_contents($file->getRealPath()), $inspection->mimeType),
            ),
            default => Storage::putFileAs(dirname($path), $file, $uuid),
        };
        if ($stored === false) {
            throw new RuntimeException('Unable to store the temporary upload.');
        }

        return ['uuid' => $uuid, 'key' => $path];
    }

    /**
     * Direct S3 uploads are not adoptable until their actual bytes pass inspection.
     * Store the inspected snapshot under a new key: neither an in-flight rewrite
     * nor replaying a still-valid POST may replace the accepted bytes.
     */
    public function complete(?Form $form, ?array $field, string $uuid, string $fileName, string $token, ?int $submissionId = null): array
    {
        try {
            $issued = json_decode(Crypt::decryptString($token), true, flags: JSON_THROW_ON_ERROR);
        } catch (DecryptException | \JsonException) {
            throw ValidationException::withMessages(['upload_token' => [trans('messages.form.invalid_file')]]);
        }
        if (
            !is_array($issued)
            || ($issued['uuid'] ?? null) !== $uuid
            || ($issued['file_name'] ?? null) !== $fileName
            || ($issued['form_id'] ?? null) !== $form?->id
            || ($issued['workspace_id'] ?? null) !== $form?->workspace_id
            || ($issued['field_id'] ?? null) !== ($field['id'] ?? null)
            || ($issued['submission_id'] ?? null) !== $submissionId
            || ($issued['expires_at'] ?? 0) <= now()->timestamp
        ) {
            throw ValidationException::withMessages(['upload_token' => [trans('messages.form.invalid_file')]]);
        }

        $pendingPath = FileUploadPathService::getPendingFileUploadPath($uuid, $form, $field['id'] ?? null);
        if (!Storage::exists($pendingPath)) {
            throw ValidationException::withMessages(['file' => [trans('messages.form.file_not_found')]]);
        }

        try {
            $size = (int) Storage::size($pendingPath);
            if ($size !== ($issued['size'] ?? null)) {
                throw ValidationException::withMessages(['file' => [trans('messages.form.invalid_file')]]);
            }
            $this->assertSizeAndQuota($size, $form, $field);
            $contents = Storage::get($pendingPath);
            if (strlen($contents) !== $size) {
                throw ValidationException::withMessages(['file' => [trans('messages.form.invalid_file')]]);
            }
            $inspection = $this->security->inspectContents($contents, $fileName);
            $this->assertFileTypes($inspection, $fileName, $form, $field);
        } catch (UploadSecurityException) {
            Storage::delete($pendingPath);
            throw ValidationException::withMessages(['file' => [trans('messages.form.invalid_file')]]);
        } catch (ValidationException | PlanLimitException $exception) {
            Storage::delete($pendingPath);
            throw $exception;
        }

        $approvedUuid = (string) Str::uuid();
        $path = FileUploadPathService::getTmpFileUploadPath($approvedUuid, $form, $field['id'] ?? null);
        $stored = Storage::put($path, $inspection->isSvg
            ? $inspection->sanitizedContents
            : $this->metadata->strip($contents, $inspection->mimeType));
        if (!$stored) {
            throw new RuntimeException('Unable to store the inspected upload.');
        }
        if (!Storage::delete($pendingPath)) {
            throw new RuntimeException('Unable to remove the unverified upload.');
        }

        return ['uuid' => $approvedUuid, 'key' => $path];
    }

    private function assertFileTypes(UploadSecurityInspection $inspection, string $fileName, ?Form $form, ?array $field): void
    {
        $types = $form && $field ? StorageFile::forField($form, $field)->fileTypes : [];
        if (!$this->security->matchesFileTypes($inspection, $fileName, $types)) {
            throw ValidationException::withMessages([
                'file' => [trans('messages.form.file_type_not_allowed', ['types' => implode(', ', $types)])],
            ]);
        }
    }
}
