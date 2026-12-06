<?php

declare(strict_types=1);

namespace App\Jobs\Signing;

use App\Jobs\Middleware\DeferWhileEntitlementWritesFrozen;
use App\Service\Plans\EntitlementWritesFrozen;
use App\Services\Signing\SigningReminderPublisher;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Support\Str;
use InvalidArgumentException;
use RuntimeException;
use Throwable;

final class PublishSigningReminder implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;

    public int $tries = 1;
    public int $timeout = 120;

    public function __construct(public readonly string $publicationUuid)
    {
        if (!Str::isUuid($publicationUuid)) {
            throw new InvalidArgumentException('A reminder publication UUID is required.');
        }
    }

    /** A re-seal's entitlement write freeze puts the publication back on the queue. */
    public function middleware(): array
    {
        return [new DeferWhileEntitlementWritesFrozen()];
    }

    public function handle(SigningReminderPublisher $publisher): void
    {
        try {
            $publisher->publish($this->publicationUuid);
        } catch (EntitlementWritesFrozen $frozen) {
            throw $frozen;
        } catch (Throwable) {
            SigningReminderPublisher::report($this->publicationUuid, 'publication_job_failed');
            throw new RuntimeException('Signing reminder publication requires operational recovery.');
        }
    }
}
