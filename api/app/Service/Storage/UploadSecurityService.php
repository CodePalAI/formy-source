<?php

namespace App\Service\Storage;

use App\Exceptions\UploadSecurityException;
use enshrined\svgSanitize\Sanitizer;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\Mime\MimeTypes;

class UploadSecurityService
{
    private const BLOCKED_EXTENSIONS = ['html', 'htm', 'xhtml', 'xml'];
    private const BLOCKED_MIME_TYPES = ['text/html', 'application/xhtml+xml', 'application/xml', 'text/xml'];
    private const PLAIN_TEXT_FORMAT_EXTENSIONS = ['csv', 'tsv', 'md', 'markdown', 'yaml', 'yml'];

    public function inspectUploadedFile(UploadedFile $file, bool $allowAiDocumentText = false): UploadSecurityInspection
    {
        $contents = $file->get();

        if (!is_string($contents)) {
            throw new UploadSecurityException('Unable to read the uploaded file.');
        }

        return $this->inspectContents($contents, $file->getClientOriginalName(), $allowAiDocumentText);
    }

    public function inspectStoredFile(string $path, ?string $originalFileName = null, bool $allowAiDocumentText = false): UploadSecurityInspection
    {
        if (!Storage::exists($path)) {
            throw new UploadSecurityException('File not found.');
        }

        return $this->inspectContents(Storage::get($path), $originalFileName, $allowAiDocumentText);
    }

    public function matchesFileTypes(UploadSecurityInspection $inspection, string $fileName, array $fileTypes): bool
    {
        if ($fileTypes === []) {
            return true;
        }

        $extension = strtolower(pathinfo($fileName, PATHINFO_EXTENSION));
        $mimeTypes = MimeTypes::getDefault()->getMimeTypes($extension);
        // These known text formats can legitimately sniff as plain text, unlike arbitrary extensions.
        if (in_array($extension, self::PLAIN_TEXT_FORMAT_EXTENSIONS, true)) {
            $mimeTypes[] = 'text/plain';
        }

        return in_array($extension, $fileTypes, true)
            && in_array($inspection->mimeType, $mimeTypes, true);
    }

    public function inspectContents(string $contents, ?string $originalFileName = null, bool $allowAiDocumentText = false): UploadSecurityInspection
    {
        $extension = strtolower((string) pathinfo($originalFileName ?? '', PATHINFO_EXTENSION));
        $mimeType = $this->detectMimeType($contents);

        if ($this->isBlockedActiveContent($extension, $mimeType)
            && ! ($allowAiDocumentText && in_array($extension, ['html', 'htm'], true))) {
            throw new UploadSecurityException('This file type is not allowed.');
        }

        if ($this->isSvg($extension, $mimeType)) {
            return new UploadSecurityInspection(
                mimeType: 'image/svg+xml',
                isImage: true,
                isSvg: true,
                sanitizedContents: $this->sanitizeSvg($contents),
            );
        }

        return new UploadSecurityInspection(
            mimeType: $mimeType,
            isImage: str_starts_with($mimeType, 'image/'),
            isSvg: false,
            sanitizedContents: null,
            isAudio: AudioMimeTypes::isAudio($mimeType),
        );
    }

    private function detectMimeType(string $contents): string
    {
        $finfo = new \finfo(FILEINFO_MIME_TYPE);
        $mimeType = $finfo->buffer($contents);

        return is_string($mimeType) && $mimeType !== ''
            ? strtolower($mimeType)
            : 'application/octet-stream';
    }

    private function isBlockedActiveContent(string $extension, string $mimeType): bool
    {
        return in_array($extension, self::BLOCKED_EXTENSIONS, true)
            || in_array($mimeType, self::BLOCKED_MIME_TYPES, true);
    }

    private function isSvg(string $extension, string $mimeType): bool
    {
        return $extension === 'svg' || $mimeType === 'image/svg+xml';
    }

    private function sanitizeSvg(string $contents): string
    {
        $sanitizer = new Sanitizer();
        $sanitized = $sanitizer->sanitize($contents);

        if (!is_string($sanitized) || trim($sanitized) === '' || stripos($sanitized, '<svg') === false) {
            throw new UploadSecurityException('Invalid SVG file.');
        }

        return $sanitized;
    }
}
