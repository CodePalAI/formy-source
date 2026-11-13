<?php

namespace App\Service\AI;

use App\Service\AI\Prompts\Form\ReadFormDocumentPrompt;

/**
 * What an AI attachment may be, and how much of it there may be.
 *
 * One place, because these numbers are asserted in four: the upload request,
 * the generation request, the browser's own pre-flight check, and the message
 * the model finally receives. When they drifted, the browser accepted a file
 * the server refused - and the author learned it after the upload, over a phone
 * connection.
 */
final class AiAttachmentTypes
{
    /**
     * @return list<string>
     */
    public static function images(): array
    {
        return ReadFormDocumentPrompt::SUPPORTED_IMAGE_MIMES;
    }

    /**
     * @return list<string>
     */
    public static function documents(): array
    {
        return ReadFormDocumentPrompt::SUPPORTED_DOCUMENT_MIMES;
    }

    /**
     * @return list<string>
     */
    public static function all(): array
    {
        return array_values(array_merge(self::images(), self::documents()));
    }

    public static function isImage(string $mimeType): bool
    {
        return in_array($mimeType, self::images(), true);
    }

    public static function isDocument(string $mimeType): bool
    {
        return in_array($mimeType, self::documents(), true);
    }

    /**
     * 15MB per file.
     *
     * A phone photo of an A4 page lands around 3-5MB and a scanned multi-page
     * PDF rarely passes 10MB, so this clears real documents while staying
     * inside what base64 inflation can put on one API call.
     */
    public const MAX_KILOBYTES_PER_FILE = 15360;

    /**
     * 40MB across one request's attachments.
     *
     * The provider refuses a request whose files total more than 50MB, and
     * base64 is what we actually send, so the ceiling here is the one that has
     * to hold. Refusing at 40 leaves room for the prompt, the schema and the
     * encoding overhead rather than discovering the limit as a provider error
     * after the author has waited for the upload.
     */
    public const MAX_TOTAL_KILOBYTES = 40960;

    /**
     * The most attachments any tier may send in one request.
     *
     * A deployment ceiling, not a plan limit: tiers cap their own count through
     * `ai_attachments_per_request`, and this is what stops a misconfigured plan
     * from asking the provider to read forty scans in one call.
     */
    public const MAX_FILES_CEILING = 10;
}
