<?php

namespace App\Service\AI\Documents;

use App\Service\AI\AiAttachmentTypes;

/** Upload acceptance and AI reading are separate limits, even for a stored Studio file. */
final class DocumentConversionLimits
{
    public static function toArray(): array
    {
        return [
            'studio_upload_max_bytes' => (int) config('studio.upload.max_kilobytes', 25 * 1024) * 1024,
            'ai_attachment_max_bytes' => AiAttachmentTypes::MAX_KILOBYTES_PER_FILE * 1024,
            'max_reading_units' => max(1, (int) config('services.openai.document_reading.max_pages', DocumentReadingPlan::DEFAULT_MAX_PAGES)),
            'text_segment_chars' => DocumentReadingPlan::TEXT_SEGMENT_CHARS,
        ];
    }
}
