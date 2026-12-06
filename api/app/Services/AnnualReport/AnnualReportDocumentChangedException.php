<?php

declare(strict_types=1);

namespace App\Services\AnnualReport;

use Illuminate\Contracts\Debug\ShouldntReport;
use Illuminate\Http\JsonResponse;
use Symfony\Component\HttpKernel\Exception\HttpException;

/** The form no longer carries the PDF that was sent (2.3.2, 2.4.5). */
final class AnnualReportDocumentChangedException extends HttpException implements ShouldntReport
{
    public function __construct()
    {
        parent::__construct(409, (string) trans('annual_report.errors.document_changed'));
    }

    public function render($request): JsonResponse
    {
        return new JsonResponse(['state' => 'document_changed', 'message' => $this->getMessage()], 409);
    }
}
