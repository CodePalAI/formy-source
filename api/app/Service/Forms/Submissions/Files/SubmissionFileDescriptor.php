<?php

namespace App\Service\Forms\Submissions\Files;

final readonly class SubmissionFileDescriptor
{
    public function __construct(
        public string $reference,
        public int $formId,
        public int $submissionId,
        public string $fieldId,
        public string $fileName,
        public string $mimeType,
        public int $size,
    ) {
        SubmissionFileReference::fromString($reference);
        if ($formId < 1 || $submissionId < 1 || !preg_match('/\A[a-zA-Z0-9_-]{1,255}\z/', $fieldId)
            || $fileName === '' || strlen($fileName) > 255 || !mb_check_encoding($fileName, 'UTF-8')
            || preg_match('~[\x00-\x1f\x7f/\\\\]~', $fileName)
            || strlen($mimeType) > 127 || !preg_match('~\A[a-z0-9!#$&^_.+-]+/[a-z0-9!#$&^_.+-]+\z~', $mimeType)
            || $size < 0 || $size > SubmissionFileConfiguration::MAX_OBJECT_BYTES) {
            throw new SubmissionFileException(SubmissionFileFailure::Tampered);
        }
    }
}
