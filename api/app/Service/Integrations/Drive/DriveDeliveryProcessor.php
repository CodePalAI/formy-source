<?php

namespace App\Service\Integrations\Drive;

use App\Events\Forms\FormSubmitted;
use App\Integrations\Google\Drive\DriveClient;
use App\Integrations\Google\Drive\DriveReceiptMismatch;
use App\Integrations\Handlers\GoogleDriveIntegration;
use App\Models\Integration\DriveSubmissionDelivery;
use App\Models\Integration\DriveSubmissionFile;
use App\Models\Integration\FormIntegration;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\RequestException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use UnexpectedValueException;

class DriveDeliveryProcessor
{
    public function __construct(
        private DriveDeliveryGuard $guard,
        private DriveDeliveryReporter $reporter,
    ) {
    }

    /**
     * One folder level OR one file per claim, keeping a 120s streamed request
     * within the 240s job/300s queue limits. Returns the next job's delay.
     */
    public function advance(int $deliveryId): ?int
    {
        $delivery = DriveSubmissionDelivery::find($deliveryId);
        if (!$delivery) {
            return null;
        }
        $token = $delivery->claim();
        if ($token === null) {
            $this->reporter->record($delivery);

            return null;
        }
        $files = $delivery->files()->get();
        if ($delivery->payload_version === DriveSubmissionDelivery::PAYLOAD_VERSION && $files->isNotEmpty()
            && $files->every(fn ($file) => $file->state === DriveSubmissionFile::STATE_VERIFIED)) {
            $this->complete($delivery, $token);

            return null;
        }
        if ($error = $this->guard->deliveryError($delivery)) {
            $this->settle($delivery, $token, $error === 'drive_source_unavailable'
                ? DriveSubmissionDelivery::STATE_CANCELLED : DriveSubmissionDelivery::STATE_BLOCKED, $error);

            return null;
        }

        $file = $files->first(fn ($file) => in_array($file->state, [
            DriveSubmissionFile::STATE_PENDING, DriveSubmissionFile::STATE_UPLOADING, DriveSubmissionFile::STATE_UNCERTAIN,
        ], true));
        if (!$file) {
            $this->complete($delivery, $token);

            return null;
        }

        $client = new DriveClient($delivery->provider);
        try {
            $destination = $delivery->destination;
            if ($destination === null) {
                $handler = $this->handler($delivery);
                $destination = $handler->deliveryRouting();
                $root = $handler->resolveDeliveryRoot($client);
                if (!DriveClient::validId($root)) {
                    throw new UnexpectedValueException('Invalid Drive root folder ID.');
                }
                $destination['folder_ids'] = [$root];
                if (!$delivery->updateOwned($token, ['destination' => $destination])) {
                    return null;
                }

                return $this->progress($delivery, $token);
            }

            $depth = count($destination['folder_ids']) - 1;
            if ($depth < count($destination['segments'])) {
                $id = $client->resolveFolderPath(
                    $destination['folder_ids'][$depth],
                    [$destination['segments'][$depth]],
                );
                if (!DriveClient::validId($id)) {
                    throw new UnexpectedValueException('Invalid Drive destination folder ID.');
                }
                $destination['folder_ids'][] = $id;
                if (!$delivery->updateOwned($token, ['destination' => $destination])) {
                    return null;
                }

                return $this->progress($delivery, $token);
            }

            return $this->upload($delivery, $file, $client, $token, $destination['folder_ids'][$depth]);
        } catch (RequestException $exception) {
            $code = 'drive_http_' . $exception->response->status();
            if ($exception->response->clientError() && $exception->response->status() !== 429) {
                $this->settle($delivery, $token, DriveSubmissionDelivery::STATE_FAILED, $code);

                return null;
            }

            return $this->retry($delivery, $token, $code, false);
        } catch (ConnectionException|UnexpectedValueException $exception) {
            return $this->retry($delivery, $token, $exception instanceof ConnectionException
                ? 'drive_transport_unavailable' : 'drive_metadata_invalid', false);
        }
    }

    private function handler(DriveSubmissionDelivery $delivery): GoogleDriveIntegration
    {
        $form = clone $delivery->form;
        foreach ($delivery->payload['schema'] as $key => $value) {
            $form->{$key} = $value;
        }
        $integration = clone $delivery->formIntegration;
        $integration->data = $delivery->settings;
        $integration->logic = $delivery->payload['logic'] ?? null;
        $integration->setRelation('provider', $delivery->provider);

        return new GoogleDriveIntegration(
            new FormSubmitted($form, $delivery->payload['answers'], $delivery->payload['meta'] ?? []),
            $integration,
            FormIntegration::getIntegration(DriveDeliveryRegistrar::INTEGRATION_ID) ?? [],
        );
    }

    private function upload(
        DriveSubmissionDelivery $delivery,
        DriveSubmissionFile $file,
        DriveClient $client,
        string $token,
        string $folderId,
    ): ?int {
        $previouslySent = $file->attempts > 0;
        $verifying = false;
        try {
            if ($previouslySent) {
                $verifying = true;
                $remote = $client->readFile($file->google_file_id);
                if ($remote !== null) {
                    return $this->confirm($delivery, $file, $token, $remote);
                }
                $verifying = false;
            }

            $disk = Storage::disk($file->storage_disk);
            if (!$disk->exists($file->storage_path)) {
                if ($previouslySent) {
                    return $this->retryFile($delivery, $file, $token, 'drive_files_missing');
                }

                return $this->unavailableFile($delivery, $file, $token, DriveSubmissionFile::STATE_MISSING, 'drive_files_missing');
            }
            $stream = $disk->readStream($file->storage_path);
            if (!is_resource($stream)) {
                return $previouslySent
                    ? $this->retryFile($delivery, $file, $token, 'drive_storage_unreadable')
                    : $this->unavailableFile($delivery, $file, $token, DriveSubmissionFile::STATE_MISSING, 'drive_storage_unreadable');
            }
            try {
                $hash = hash_init('md5');
                $size = hash_update_stream($hash, $stream);
                if ($size === false) {
                    throw new UnexpectedValueException('Stored upload could not be read.');
                }
                $md5 = hash_final($hash);
            } finally {
                fclose($stream);
            }
            if ($file->content_md5 !== null && ($file->content_md5 !== $md5 || $file->size !== $size)) {
                return $this->unavailableFile($delivery, $file, $token, $previouslySent
                    ? DriveSubmissionFile::STATE_UNCERTAIN : DriveSubmissionFile::STATE_FAILED, 'drive_source_changed');
            }

            if (!$file->google_file_id) {
                $id = $client->generateFileId();
                if (!$this->saveFile($delivery, $file, $token, [
                    'google_file_id' => $id,
                    'folder_id' => $folderId,
                    'content_md5' => $md5,
                    'size' => $size,
                    'mime_type' => $disk->mimeType($file->storage_path) ?: 'application/octet-stream',
                ])) {
                    return null;
                }
            }

            // Each actual attempt opens a NEW stream. Neither Laravel retries
            // nor a timeout recovery may reuse the exhausted previous body.
            $stream = $disk->readStream($file->storage_path);
            if (!is_resource($stream)) {
                return $previouslySent
                    ? $this->retryFile($delivery, $file, $token, 'drive_storage_unreadable')
                    : $this->unavailableFile($delivery, $file, $token, DriveSubmissionFile::STATE_MISSING, 'drive_storage_unreadable');
            }
            try {
                if (!$this->saveFile($delivery, $file, $token, [
                    'state' => DriveSubmissionFile::STATE_UPLOADING,
                    'attempts' => $file->attempts + 1,
                ])) {
                    return null;
                }
                try {
                    $client->upload($file->folder_id, $file->name, $stream, $file->mime_type, $file->google_file_id, [
                        'formy_upload' => $file->identity_marker,
                        'formy_account' => $delivery->account_hash,
                    ]);
                } catch (RequestException $exception) {
                    if ($exception->response->status() !== 409) {
                        throw $exception;
                    }
                }
            } finally {
                if (is_resource($stream)) {
                    fclose($stream);
                }
            }

            $verifying = true;
            $remote = $client->readFile($file->google_file_id);
            if ($remote === null) {
                return $this->retryFile($delivery, $file, $token, 'drive_receipt_unconfirmed');
            }

            return $this->confirm($delivery, $file, $token, $remote);
        } catch (DriveReceiptMismatch $exception) {
            return $this->unavailableFile($delivery, $file, $token, DriveSubmissionFile::STATE_FAILED, 'drive_receipt_mismatch');
        } catch (RequestException $exception) {
            $code = 'drive_http_' . $exception->response->status();
            if (!$previouslySent && !$verifying && $exception->response->clientError()
                && !in_array($exception->response->status(), [409, 429], true)) {
                return $this->unavailableFile($delivery, $file, $token, DriveSubmissionFile::STATE_FAILED, $code);
            }

            return $file->attempts > 0
                ? $this->retryFile($delivery, $file, $token, $code)
                : $this->retry($delivery, $token, $code, false);
        } catch (ConnectionException|UnexpectedValueException $exception) {
            $code = $exception instanceof ConnectionException ? 'drive_transport_unavailable' : 'drive_metadata_invalid';

            return $file->attempts > 0
                ? $this->retryFile($delivery, $file, $token, $code)
                : $this->retry($delivery, $token, $code, false);
        }
    }

    private function confirm(DriveSubmissionDelivery $delivery, DriveSubmissionFile $file, string $token, array $remote): ?int
    {
        if (!is_string($remote['id'] ?? null) || !is_array($remote['parents'] ?? null)
            || !is_string($remote['mimeType'] ?? null)) {
            throw new UnexpectedValueException('Incomplete Drive file metadata.');
        }
        if ($remote['id'] !== $file->google_file_id
            || ($remote['trashed'] ?? null) !== false
            || $remote['parents'] !== [$file->folder_id]
            || str_starts_with($remote['mimeType'], 'application/vnd.google-apps.')
            || ($remote['appProperties']['formy_upload'] ?? null) !== $file->identity_marker
            || ($remote['appProperties']['formy_account'] ?? null) !== $delivery->account_hash
            || ($remote['md5Checksum'] ?? null) !== $file->content_md5
            || (string) ($remote['size'] ?? '') !== (string) $file->size) {
            throw new DriveReceiptMismatch();
        }
        // A verified binary file may open in a Google editor (including
        // Office editing). Unknown URL shapes must not cause another upload.
        // Discard untrusted URLs and use this verified ID's Drive viewer,
        // preserving any read-only resource key returned with its metadata.
        $link = DriveClient::validFileLink($remote['webViewLink'] ?? null, $file->google_file_id)
            ? $remote['webViewLink']
            : DriveClient::fileLink(
                $file->google_file_id,
                is_string($remote['resourceKey'] ?? null) ? $remote['resourceKey'] : null,
            );
        if (!$this->saveFile($delivery, $file, $token, [
            'state' => DriveSubmissionFile::STATE_VERIFIED,
            'file_link' => $link,
            'folder_link' => DriveClient::folderLink($file->folder_id),
            'verified_at' => now(),
            'error_code' => null,
            'error_message' => null,
        ])) {
            return null;
        }

        return $this->progress($delivery, $token);
    }

    private function saveFile(DriveSubmissionDelivery $delivery, DriveSubmissionFile $file, string $token, array $attributes): bool
    {
        return DB::transaction(function () use ($delivery, $file, $token, $attributes): bool {
            $current = DriveSubmissionDelivery::query()->whereKey($delivery->id)->lockForUpdate()->first();
            if (!$current?->ownsClaim($token)) {
                return false;
            }
            $stored = $current->files()->whereKey($file->id)->first();
            if (!$stored || $stored->state === DriveSubmissionFile::STATE_VERIFIED) {
                return false;
            }
            if (isset($attributes['google_file_id']) && $stored->google_file_id !== null
                && $stored->google_file_id !== $attributes['google_file_id']) {
                throw new \LogicException('A Drive upload ID cannot be replaced.');
            }
            $stored->update($attributes);
            $file->refresh();

            return true;
        });
    }

    private function unavailableFile(
        DriveSubmissionDelivery $delivery,
        DriveSubmissionFile $file,
        string $token,
        string $state,
        string $code,
    ): ?int {
        if (!$this->saveFile($delivery, $file, $token, [
            'state' => $state, 'error_code' => $code, 'error_message' => DriveDeliveryReporter::message($code),
        ])) {
            return null;
        }
        if ($state === DriveSubmissionFile::STATE_UNCERTAIN) {
            $this->settle($delivery, $token, DriveSubmissionDelivery::STATE_UNCERTAIN, $code);

            return null;
        }

        return $this->progress($delivery, $token);
    }

    private function retryFile(DriveSubmissionDelivery $delivery, DriveSubmissionFile $file, string $token, string $code): ?int
    {
        if (!$this->saveFile($delivery, $file, $token, [
            'state' => DriveSubmissionFile::STATE_UNCERTAIN,
            'error_code' => $code,
            'error_message' => DriveDeliveryReporter::message($code),
        ])) {
            return null;
        }

        return $this->retry($delivery, $token, $code, true);
    }

    public static function maxRetries(): int
    {
        return max(0, min(5, (int) config('google_drive.delivery_max_retries', 3)));
    }

    public static function retryDelay(int $retryCount): int
    {
        $delays = (array) config('google_drive.delivery_retry_seconds', [60, 300, 1800]);

        return max(30, min(3600, (int) ($delays[$retryCount] ?? 1800)));
    }

    private function retry(DriveSubmissionDelivery $delivery, string $token, string $code, bool $uncertain): ?int
    {
        $delay = $delivery->retry_count < self::maxRetries() ? self::retryDelay($delivery->retry_count) : null;
        $state = $uncertain ? DriveSubmissionDelivery::STATE_UNCERTAIN
            : ($delay !== null ? DriveSubmissionDelivery::STATE_PENDING : DriveSubmissionDelivery::STATE_FAILED);
        $saved = $this->settle($delivery, $token, $state, $code, [
            'retry_count' => $delivery->retry_count + 1,
            'next_attempt_at' => $delay !== null ? now()->addSeconds($delay) : null,
        ]);

        return $saved ? $delay : null;
    }

    private function progress(DriveSubmissionDelivery $delivery, string $token): ?int
    {
        return $this->settle($delivery, $token, DriveSubmissionDelivery::STATE_PENDING, null, [
            'retry_count' => 0, 'next_attempt_at' => now(),
        ]) ? 0 : null;
    }

    private function complete(DriveSubmissionDelivery $delivery, string $token): void
    {
        $files = $delivery->files()->get();
        $verified = $files->where('state', DriveSubmissionFile::STATE_VERIFIED)->count();
        $state = match (true) {
            $files->isEmpty() => DriveSubmissionDelivery::STATE_NO_FILES,
            $verified === $files->count() => DriveSubmissionDelivery::STATE_SUCCEEDED,
            $verified > 0 => DriveSubmissionDelivery::STATE_PARTIAL,
            $files->every(fn ($file) => $file->state === DriveSubmissionFile::STATE_MISSING) => DriveSubmissionDelivery::STATE_MISSING_FILES,
            default => DriveSubmissionDelivery::STATE_FAILED,
        };
        $code = match ($state) {
            DriveSubmissionDelivery::STATE_SUCCEEDED => null,
            DriveSubmissionDelivery::STATE_NO_FILES => 'no_files_submitted',
            DriveSubmissionDelivery::STATE_PARTIAL => 'drive_partially_delivered',
            DriveSubmissionDelivery::STATE_MISSING_FILES => 'drive_files_missing',
            default => $files->first(fn ($file) => $file->error_code !== null)?->error_code ?? 'drive_delivery_failed',
        };
        $this->settle($delivery, $token, $state, $code, [
            'delivered_at' => $state === DriveSubmissionDelivery::STATE_SUCCEEDED ? now() : null,
        ]);
    }

    private function settle(
        DriveSubmissionDelivery $delivery,
        string $token,
        string $state,
        ?string $code,
        array $attributes = [],
    ): bool {
        return DB::transaction(function () use ($delivery, $token, $state, $code, $attributes): bool {
            $saved = $delivery->finish($token, $state, $attributes + [
                'error_code' => $code,
                'error_message' => $code ? DriveDeliveryReporter::message($code) : null,
                'next_attempt_at' => null,
            ]);
            if ($saved) {
                $this->reporter->record($delivery);
            }

            return $saved;
        });
    }
}
