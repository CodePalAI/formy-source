<?php

declare(strict_types=1);

namespace App\Services\AnnualReport;

use Illuminate\Contracts\Debug\ShouldntReport;
use Illuminate\Http\JsonResponse;
use Symfony\Component\HttpKernel\Exception\HttpException;

/** The request is not in a state that allows this step (signed, cancelled, expired…). */
final class AnnualReportConflictException extends HttpException implements ShouldntReport
{
    public function __construct(public readonly string $state, ?string $message = null)
    {
        parent::__construct(409, $message ?? (string) trans('annual_report.errors.not_actionable'));
    }

    public function render($request): JsonResponse
    {
        return new JsonResponse(['state' => $this->state, 'message' => $this->getMessage()], 409);
    }
}
