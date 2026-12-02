<?php

declare(strict_types=1);

namespace App\Services\AnnualReport;

use Illuminate\Contracts\Debug\ShouldntReport;
use Illuminate\Http\JsonResponse;
use Symfony\Component\HttpKernel\Exception\HttpException;

/** A signed annual report is locked against changes, the workspace's own included (rule 2.4.3). */
final class AnnualReportResponseLockedException extends HttpException implements ShouldntReport
{
    public const CODE = 'annual_report_signed';

    public function __construct()
    {
        parent::__construct(423, (string) trans('annual_report.errors.signed_response_locked'));
    }

    public function render($request): JsonResponse
    {
        return new JsonResponse(['code' => self::CODE, 'message' => $this->getMessage()], 423);
    }
}
