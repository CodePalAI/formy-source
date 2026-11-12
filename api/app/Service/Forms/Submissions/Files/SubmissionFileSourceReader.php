<?php

namespace App\Service\Forms\Submissions\Files;

use App\Exceptions\UploadSecurityException;
use App\Http\Controllers\Forms\FormController;
use App\Models\Forms\Form;
use App\Rules\StorageFile;
use App\Service\Storage\FileUploadPathService;
use App\Service\Storage\UploadSecurityService;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Storage;
use JsonException;
use League\Flysystem\Local\LocalFilesystemAdapter;
use League\Flysystem\FilesystemException;

final class SubmissionFileSourceReader
{
    public function __construct(private readonly UploadSecurityService $security)
    {
    }

    /** @return array{contents:string, name:string, mime_type:string, bytes:int, digest:string} */
    public function read(
        SubmissionFileStripes $stripes,
        string $id,
        SubmissionFileSource $source,
        SubmissionFileIntent $intent,
        Form $form,
        array $field,
        int $maximum,
    ): array {
        $stripes->assertIo($id);
        [$contents, $name] = match ($source->kind) {
            SubmissionFileSourceKind::Upload => [
                $this->uploaded($source, $maximum), $source->upload->getClientOriginalName(),
            ],
            SubmissionFileSourceKind::Temporary => $this->temporary($source, $intent, $form, $maximum),
            SubmissionFileSourceKind::Signature => [$this->signature($source->material(), $maximum), 'signature.png'],
            SubmissionFileSourceKind::FormAsset => $this->asset($source, $form, $maximum),
        };
        if ($name === '' || strlen($name) > 255 || !mb_check_encoding($name, 'UTF-8')
            || preg_match('~[\x00-\x1f\x7f/\\\\]~', $name) || strlen($contents) > $maximum) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidSource);
        }
        try {
            $inspection = $this->security->inspectContents($contents, $name);
        } catch (UploadSecurityException) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidSource);
        }
        if (!$this->security->matchesFileTypes($inspection, $name, StorageFile::forField($form, $field)->fileTypes)) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidSource);
        }
        $contents = $inspection->sanitizedContents ?? $contents;
        if (strlen($contents) > $maximum) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidSource);
        }

        return [
            'contents' => $contents, 'name' => $name, 'mime_type' => $inspection->mimeType,
            'bytes' => strlen($contents), 'digest' => hash('sha256', $contents),
        ];
    }

    private function uploaded(SubmissionFileSource $source, int $maximum): string
    {
        if (!$source->upload->isValid() || ($path = $source->upload->getRealPath()) === false) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidSource);
        }
        (new SubmissionFileLocalMount())->assertLocal(dirname($path));
        $stat = @lstat($path);
        if (!is_array($stat) || ($stat['mode'] & 0170000) !== 0100000 || $stat['size'] > $maximum) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidSource);
        }
        $stream = @fopen($path, 'rb');

        return $this->consume($stream, $maximum);
    }

    private function temporary(SubmissionFileSource $source, SubmissionFileIntent $intent, Form $form, int $maximum): array
    {
        try {
            $issued = json_decode(Crypt::decryptString($source->material()), true, 16, JSON_THROW_ON_ERROR);
        } catch (DecryptException | JsonException) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidSource);
        }
        if (!is_array($issued) || ($issued['uuid'] ?? null) !== $source->uuid
            || ($issued['file_name'] ?? null) !== $source->name || ($issued['form_id'] ?? null) !== $form->id
            || ($issued['workspace_id'] ?? null) !== $form->workspace_id
            || ($issued['field_id'] ?? null) !== $intent->fieldId
            || ($issued['submission_id'] ?? null) !== $intent->target->submissionId
            || !is_int($issued['expires_at'] ?? null) || $issued['expires_at'] <= now()->timestamp) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidSource);
        }
        $path = FileUploadPathService::getTmpFileUploadPath($source->uuid, $form, $intent->fieldId);
        $contents = $this->stored($path, $maximum);
        if (strlen($contents) !== ($issued['size'] ?? null)) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidSource);
        }

        return [$contents, $source->name];
    }

    private function asset(SubmissionFileSource $source, Form $form, int $maximum): array
    {
        $url = $form->getAttribute($source->asset);
        $reference = parse_url(route('forms.assets.show', ['assetFileName' => '__native_asset__']));
        $parts = is_string($url) ? parse_url($url) : false;
        if (!is_array($parts) || isset($parts['user']) || isset($parts['pass']) || isset($parts['query']) || isset($parts['fragment'])
            || array_intersect_key($parts, array_flip(['scheme', 'host', 'port']))
                !== array_intersect_key($reference, array_flip(['scheme', 'host', 'port']))
            || dirname($parts['path'] ?? '') !== dirname($reference['path'])) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidSource);
        }
        $name = rawurldecode(basename($parts['path']));
        if (in_array($name, ['', '.', '..'], true) || str_contains($name, '/') || str_contains($name, '\\')
            || preg_match('/[\x00-\x1f\x7f]/', $name)) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidSource);
        }

        return [$this->stored(FormController::ASSETS_UPLOAD_PATH.'/'.$name, $maximum), $name];
    }

    private function stored(string $path, int $maximum): string
    {
        $name = config('filesystems.default');
        $config = is_string($name) ? config('filesystems.disks.'.$name) : null;
        if (!is_array($config) || ($config['driver'] ?? null) !== 'local'
            || !is_string($config['root'] ?? null) || ($root = realpath($config['root'])) === false) {
            throw new SubmissionFileException(SubmissionFileFailure::Unavailable);
        }
        (new SubmissionFileLocalMount())->assertLocal($root);
        $disk = Storage::disk($name);
        if (get_class($disk->getAdapter()) !== LocalFilesystemAdapter::class) {
            throw new SubmissionFileException(SubmissionFileFailure::Unavailable);
        }
        $actual = realpath($root.'/'.$path);
        if ($actual === false || $actual !== $root.'/'.$path || !is_file($actual)) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidSource);
        }

        try {
            return $this->consume($disk->readStream($path), $maximum);
        } catch (FilesystemException) {
            throw new SubmissionFileException(SubmissionFileFailure::IoFailed);
        }
    }

    private function consume($stream, int $maximum): string
    {
        if (!is_resource($stream)) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidSource);
        }
        try {
            $contents = stream_get_contents($stream, $maximum + 1);
            if (!is_string($contents) || strlen($contents) > $maximum || (!feof($stream) && fgetc($stream) !== false)) {
                throw new SubmissionFileException(SubmissionFileFailure::InvalidSource);
            }

            return $contents;
        } finally {
            fclose($stream);
        }
    }

    private function signature(string $value, int $maximum): string
    {
        if (!str_starts_with($value, 'data:image/png;base64,') || strlen($value) > 32 + (int) ceil($maximum * 4 / 3)
            || !function_exists('imagecreatefromstring')) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidSource);
        }
        $bytes = base64_decode(substr($value, strlen('data:image/png;base64,')), true);
        $size = is_string($bytes) ? @getimagesizefromstring($bytes) : false;
        if (!is_array($size) || $size[2] !== IMAGETYPE_PNG || $size[0] * $size[1] > 4194304) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidSource);
        }
        $image = @imagecreatefromstring($bytes);
        if ($image === false) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidSource);
        }
        imagealphablending($image, false);
        imagesavealpha($image, true);
        ob_start();
        try {
            if (!imagepng($image)) {
                throw new SubmissionFileException(SubmissionFileFailure::InvalidSource);
            }
            $contents = ob_get_contents();
        } finally {
            ob_end_clean();
            imagedestroy($image);
        }
        if (!is_string($contents) || strlen($contents) > $maximum) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidSource);
        }

        return $contents;
    }
}
