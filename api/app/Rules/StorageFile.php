<?php

namespace App\Rules;

use App\Exceptions\UploadSecurityException;
use App\Http\Requests\UploadAssetRequest;
use App\Service\Storage\FileUploadPathService;
use App\Service\Storage\FilenameUrlEncoder;
use App\Models\Forms\Form;
use App\Service\Storage\StorageFileNameParser;
use App\Service\Storage\UploadSecurityInspection;
use App\Service\Storage\UploadSecurityService;
use Closure;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Support\Facades\Storage;

class StorageFile implements ValidationRule
{
    public string $error;

    public ?UploadSecurityInspection $inspection = null;

    public function __construct(public int $maxSize, public array $fileTypes = [], public ?Form $form = null, public ?string $fieldId = null)
    {
        $this->error = (string) trans('messages.form.invalid_file');
        $this->fileTypes = self::normalizeFileTypes($fileTypes);
    }

    public static function forField(Form $form, array $field): self
    {
        return new self(
            self::maxSizeForField($form, $field),
            explode(',', $field['allowed_file_types'] ?? ''),
            $form,
            $field['id'],
        );
    }

    public static function maxSizeForField(Form $form, array $field): int
    {
        $workspaceLimit = $form->workspace->max_file_size;
        $fieldLimit = $field['max_file_size'] ?? null;

        return $fieldLimit > 0 ? (int) min($fieldLimit * 1000000, $workspaceLimit) : $workspaceLimit;
    }

    private static function normalizeFileTypes(array $fileTypes): array
    {
        return array_values(array_filter(array_map(
            fn ($type) => strtolower(ltrim(trim($type), '.')),
            $fileTypes,
        )));
    }

    /**
     * File can have 2 formats:
     * - file-name_{uuid}.{ext}
     * - {uuid}
     *
     * @param  string  $attribute
     * @param  mixed  $value
     */
    public function passes($attribute, $value): bool
    {
        if (!is_string($value)) {
            return false;
        }

        // Losing new-upload entitlement must not remove a file already stored for this form.
        if ($this->form && $this->fieldId !== null && !$this->form->hasFeature('file_upload')) {
            return $this->referencesStoredFile($this->form, $value);
        }

        // Preserve saved URLs, but a URL naming temporary bytes is still an upload.
        if (filter_var($value, FILTER_VALIDATE_URL) !== false) {
            $parser = StorageFileNameParser::parse($value);
            if (!$parser->uuid || !Storage::exists(FileUploadPathService::resolveTmpFileUploadPath($parser->uuid, $this->form, $this->fieldId))) {
                return true;
            }
            if (!$value = $parser->getMovedFileName()) {
                return false;
            }
        }
        $fileNameParser = StorageFileNameParser::parse($value);
        if (!$uuid = $fileNameParser->uuid) {
            return false;
        }
        // A reference that names no stored file of its own is not one.
        if (($storedName = $fileNameParser->getMovedFileName()) === null) {
            return false;
        }

        // This is use when updating a record, and file uploads aren't changed.
        if ($this->form) {
            if (Storage::exists(FileUploadPathService::getFileUploadPath($this->form->id, $storedName))) {
                return true;
            }
        }

        $filePath = FileUploadPathService::resolveTmpFileUploadPath($uuid, $this->form, $this->fieldId);
        if (! Storage::exists($filePath)) {
            return false;
        }

        $maxSize = $filePath === FileUploadPathService::getTmpFileUploadPath($uuid)
            ? min($this->maxSize, UploadAssetRequest::FORM_ASSET_MAX_SIZE)
            : $this->maxSize;

        if (Storage::size($filePath) > $maxSize) {
            $this->error = (string) trans('messages.form.file_too_large');

            return false;
        }

        $security = app(UploadSecurityService::class);
        try {
            $this->inspection = $security->inspectStoredFile($filePath, $value);
        } catch (UploadSecurityException) {
            return false;
        }

        if (!$security->matchesFileTypes($this->inspection, $value, $this->fileTypes)) {
            $this->error = (string) trans('messages.form.file_type_not_allowed', [
                'types' => implode(', ', $this->fileTypes),
            ]);

            return false;
        }

        return true;
    }

    private function referencesStoredFile(Form $form, string $value): bool
    {
        if (filter_var($value, FILTER_VALIDATE_URL) !== false) {
            $value = rawurldecode(basename((string) parse_url($value, PHP_URL_PATH)));
            if (FilenameUrlEncoder::isEncoded($value)) {
                $value = FilenameUrlEncoder::decode($value);
            }
        }

        $fileName = StorageFileNameParser::parse($value)->getMovedFileName();

        return $fileName !== null
            && Storage::exists(FileUploadPathService::getFileUploadPath($form->id, $fileName));
    }

    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        if (!$this->passes($attribute, $value)) {
            $fail($this->message());
        }
    }

    public function message(): string
    {
        return $this->error;
    }
}
