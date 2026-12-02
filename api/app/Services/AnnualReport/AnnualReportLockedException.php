<?php

declare(strict_types=1);

namespace App\Services\AnnualReport;

use Carbon\CarbonInterface;
use Illuminate\Contracts\Debug\ShouldntReport;
use Illuminate\Http\JsonResponse;
use Symfony\Component\HttpKernel\Exception\HttpException;

/** Too many wrong pre-agreed details: the link waits before the next try. */
final class AnnualReportLockedException extends HttpException implements ShouldntReport
{
    public function __construct(public readonly CarbonInterface $lockedUntil)
    {
        parent::__construct(423, (string) trans('annual_report.errors.locked', [
            'time' => $lockedUntil->copy()->timezone('Asia/Jerusalem')->format('H:i'),
        ]));
    }

    public function render($request): JsonResponse
    {
        return new JsonResponse([
            'state' => 'locked',
            'locked_until' => $this->lockedUntil->toIso8601String(),
            'message' => $this->getMessage(),
        ], 423);
    }
}
