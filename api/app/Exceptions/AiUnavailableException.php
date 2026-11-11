<?php

namespace App\Exceptions;

use App\Service\AI\AiFailure;
use Illuminate\Contracts\Debug\ShouldntReport;
use Illuminate\Http\JsonResponse;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * The AI provider is known to be unavailable, so a new request is refused
 * before it is charged, queued or waited on. Reported once, where it was
 * found ({@see AiFailure::note()}), not on every refusal.
 *
 * An HttpException so that callers which pass an HTTP refusal's message on to
 * the author - the archive importer reports each refused file by name - show
 * this sentence rather than a generic one.
 *
 * 424 Failed Dependency rather than 503: in this app a 503 means the request
 * never reached Laravel, so the browser files it in Sentry as a gateway outage
 * (client/lib/sentry/apiFailure.js) and the API 5xx alarm counts it. This
 * refusal is the application answering on purpose.
 */
class AiUnavailableException extends HttpException implements ShouldntReport
{
    public function __construct()
    {
        parent::__construct(424, AiFailure::message(AiFailure::UNAVAILABLE));
    }

    public function render($request): JsonResponse
    {
        return new JsonResponse([
            'message' => $this->getMessage(),
            'code' => AiFailure::UNAVAILABLE,
        ], 424);
    }
}
