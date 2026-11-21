<?php

declare(strict_types=1);

namespace App\Services\AnnualReport;

use Illuminate\Contracts\Debug\ShouldntReport;
use Illuminate\Http\JsonResponse;
use Symfony\Component\HttpKernel\Exception\HttpException;

/** A wrong pre-agreed detail, with the tries left before the link locks. */
final class AnnualReportPasscodeRejectedException extends HttpException implements ShouldntReport
{
    public function __construct(public readonly int $attemptsLeft)
    {
        parent::__construct(422, (string) trans('annual_report.errors.passcode_invalid'));
    }

    public function render($request): JsonResponse
    {
        return new JsonResponse([
            'message' => $this->getMessage(),
            'errors' => ['passcode' => [$this->getMessage()]],
            'attempts_left' => $this->attemptsLeft,
        ], 422);
    }
}
