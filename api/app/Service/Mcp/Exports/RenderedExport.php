<?php

namespace App\Service\Mcp\Exports;

use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;

final readonly class RenderedExport
{
    public int $bytes;

    public string $digest;

    public function __construct(
        public ExportFormat $format,
        #[\SensitiveParameter] public string $content,
        ExportLimits $limits = new ExportLimits(),
    ) {
        $this->bytes = strlen($content);
        if ($this->bytes < 1 || $this->bytes > $limits->fileBytes) {
            throw new ContractViolation(ErrorCode::Limit);
        }
        if ($format === ExportFormat::Xlsx) {
            (new XlsxExportCodec($limits))->assertValid($content);
        } elseif (! mb_check_encoding($content, 'UTF-8')) {
            throw new ContractViolation(ErrorCode::Limit);
        }
        $this->digest = hash('sha256', $content);
    }
}
