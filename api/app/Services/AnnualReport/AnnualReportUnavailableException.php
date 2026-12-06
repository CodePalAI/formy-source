<?php

declare(strict_types=1);

namespace App\Services\AnnualReport;

use Illuminate\Contracts\Debug\ShouldntReport;
use Illuminate\Http\JsonResponse;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * Signing is refused for a reason that is the representative's to know (the
 * workspace's signed-document allowance). The signer is told it cannot be
 * signed now, and nothing about why.
 */
final class AnnualReportUnavailableException extends HttpException implements ShouldntReport
{
    public function __construct(string $message)
    {
        parent::__construct(422, $message);
    }

    public function render($request): JsonResponse
    {
        return new JsonResponse(['code' => 'signing_unavailable', 'message' => $this->getMessage()], 422);
    }
}
