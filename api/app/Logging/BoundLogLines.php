<?php

declare(strict_types=1);

namespace App\Logging;

use Illuminate\Log\Logger;
use Monolog\Formatter\LineFormatter;
use Monolog\Handler\StreamHandler;

/**
 * Writes the stream channels (stderr, which ECS ships to CloudWatch, and the
 * local log files) through BoundedLineFormatter. A channel configured with
 * a formatter of its own, and every other handler (Sentry, Slack), keep
 * theirs.
 */
final class BoundLogLines
{
    public function __invoke(Logger $logger): void
    {
        foreach ($logger->getLogger()->getHandlers() as $handler) {
            if ($handler instanceof StreamHandler && $handler->getFormatter()::class === LineFormatter::class) {
                $handler->setFormatter(BoundedLineFormatter::from($handler->getFormatter()));
            }
        }
    }
}
