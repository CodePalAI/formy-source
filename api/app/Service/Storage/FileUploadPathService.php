<?php

namespace App\Service\Storage;

use App\Models\Forms\Form;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * Service for managing file upload paths in the application
 *
 * This service centralizes all path generation for file uploads, ensuring
 * consistent path structures throughout the application.
 */
class FileUploadPathService
{
    /**
     * Base path for form submission file uploads
     */
    private const FILE_UPLOAD_PATH = 'forms/?/submissions';

    /**
     * Base path for temporary file uploads
     */
    private const TMP_FILE_UPLOAD_PATH = 'tmp/';

    /**
     * Generate the file upload path for a specific form
     *
     * @param int|string $formId The form ID
     * @param string|null $fileName Optional filename to append
     * @return string The complete file upload path
     *
     * @example FileUploadPathService::getFileUploadPath(123) // returns "forms/123/submissions"
     * @example FileUploadPathService::getFileUploadPath(123, "document.pdf") // returns "forms/123/submissions/document.pdf"
     */
    public static function getFileUploadPath(int|string $formId, ?string $fileName = null): string
    {
        // Validate form ID to prevent path traversal attacks
        self::validatePathComponent($formId);

        $path = Str::of(self::FILE_UPLOAD_PATH)->replace('?', $formId);

        if ($fileName) {
            // Validate filename
            self::validatePathComponent($fileName);

            // Ensure consistent directory separator
            $path = Str::finish($path, '/') . $fileName;
        }

        return $path;
    }

    /**
     * Generate the temporary file upload path
     *
     * @param string|null $fileName Optional filename to append
     * @return string The complete temporary file upload path
     *
     * @example FileUploadPathService::getTmpFileUploadPath() // returns "tmp/"
     * @example FileUploadPathService::getTmpFileUploadPath("abc123") // returns "tmp/abc123"
     */
    public static function getTmpFileUploadPath(?string $fileName = null, ?Form $form = null, ?string $fieldId = null): string
    {
        $path = self::TMP_FILE_UPLOAD_PATH;

        if ($form !== null && $fieldId !== null) {
            self::validatePathComponent($form->workspace_id);
            self::validatePathComponent($form->id);
            self::validatePathComponent($fieldId);
            $path .= 'workspaces/' . $form->workspace_id . '/forms/' . $form->id . '/' . $fieldId . '/';
        }

        if ($fileName) {
            // Validate filename
            self::validatePathComponent($fileName);

            // Ensure consistent directory separator
            $path = Str::finish($path, '/') . $fileName;
        }

        return $path;
    }

    /**
     * Where a staged AI attachment lives.
     *
     * The uploader's id is a path segment rather than a column, which is what
     * makes ownership unforgeable without a table: an attachment id names a
     * file only underneath the account that uploaded it, so a caller passing
     * somebody else's id resolves to a path that does not exist for them.
     *
     * @example FileUploadPathService::getAiAttachmentPath(12, 'a1b2') // "tmp/ai/12/a1b2"
     */
    public static function getAiAttachmentPath(int $userId, ?string $attachmentId = null): string
    {
        self::validatePathComponent($userId);

        $path = self::TMP_FILE_UPLOAD_PATH . 'ai/' . $userId;

        if ($attachmentId !== null) {
            self::validatePathComponent($attachmentId);
            $path .= '/' . $attachmentId;
        }

        return $path;
    }

    /**
     * Where an AI attachment retained for admin support access lives.
     *
     * This is deliberately outside `tmp/`: staged uploads still have a 24-hour
     * abandoned-upload sweep, while retained files follow the completion's
     * own expiry timestamp.
     */
    public static function getRetainedAiAttachmentPath(int|string $completionId, string $attachmentId, ?string $fileName = null): string
    {
        self::validatePathComponent($completionId);
        self::validatePathComponent($attachmentId);

        $path = 'ai-attachments/' . $completionId . '/' . $attachmentId;

        if ($fileName !== null) {
            self::validatePathComponent($fileName);
            $path .= '/' . $fileName;
        }

        return $path;
    }

    public static function getPendingFileUploadPath(string $uuid, ?Form $form = null, ?string $fieldId = null): string
    {
        self::validatePathComponent($uuid);

        return self::getTmpFileUploadPath(null, $form, $fieldId) . 'pending/' . $uuid;
    }

    /**
     * Legacy/asset uploads remain usable, but callers must retain their 5 MB cap.
     * Never search another form, field or workspace for a contextual upload.
     */
    public static function resolveTmpFileUploadPath(string $uuid, ?Form $form = null, ?string $fieldId = null): string
    {
        $scopedPath = self::getTmpFileUploadPath($uuid, $form, $fieldId);

        return Storage::exists($scopedPath) ? $scopedPath : self::getTmpFileUploadPath($uuid);
    }

    /**
     * Validates a path component to prevent path traversal attacks
     *
     * @param string|int $component The path component to validate
     * @throws \InvalidArgumentException If the path component contains invalid characters
     */
    private static function validatePathComponent(string|int $component): void
    {
        $component = (string) $component;

        // Check for path traversal attempts or problematic characters
        if (
            str_contains($component, '/') ||
            str_contains($component, '\\')
        ) {
            throw new \InvalidArgumentException('Path component contains invalid characters');
        }
    }
}
