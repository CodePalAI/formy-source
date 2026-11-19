<?php

namespace App\Service\Mcp\Artifacts;

use App\Service\Mcp\Exports\ExportFormat;
use App\Service\Mcp\Exports\RenderedExport;
use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\SchemaValidator;
use App\Service\Storage\ContentDispositionBuilder;
use SensitiveParameter;
use Symfony\Component\HttpFoundation\Response;

final readonly class ArtifactDownload
{
    public function __construct(private string $artifactId, #[SensitiveParameter] private RenderedExport $file)
    {
        (new SchemaValidator())->validate(Scalars::uuid(), $artifactId);
    }

    public function response(): Response
    {
        return new Response($this->file->content, 200, [
            'Content-Type' => $this->file->format->mediaType().($this->file->format === ExportFormat::Xlsx ? '' : '; charset=UTF-8'),
            'Content-Length' => (string) $this->file->bytes,
            'Content-Disposition' => ContentDispositionBuilder::attachment('formy-submissions-'.$this->artifactId.'.'.$this->file->format->value),
            'X-Content-Type-Options' => 'nosniff',
            'Content-Security-Policy' => "sandbox; default-src 'none'",
            'Cache-Control' => 'private, no-store, max-age=0',
            'Pragma' => 'no-cache',
            'Expires' => '0',
            'Accept-Ranges' => 'none',
        ]);
    }
}
