<?php

namespace App\Service\Forms\Submissions\Files;

use App\Service\Plans\NativeEntitlementRoots;
use Closure;
use Illuminate\Support\Facades\DB;
use LogicException;
use Throwable;
use WeakMap;

final class SubmissionFileStripes
{
    private static ?self $active = null;
    /** @var WeakMap<CompletionReleaseProof, string>|null */
    private static ?WeakMap $releaseProofs = null;
    private bool $open = true;
    private bool $io = false;

    private function __construct(
        private array $handles,
        private readonly array $ids,
        private readonly SubmissionFileLocalStore $store,
        private readonly ?CompletionReleaseFrame $completionFrame = null,
    ) {
    }

    public static function assertOutside(): void
    {
        if (DB::connection()->transactionLevel() !== 0 || app(NativeEntitlementRoots::class)->current() !== null) {
            throw new SubmissionFileException(SubmissionFileFailure::IoForbidden);
        }
    }

    public static function assertEntry(): void
    {
        self::assertOutside();
        if (self::$active !== null) {
            throw new SubmissionFileException(SubmissionFileFailure::IoForbidden);
        }
    }

    public static function run(
        SubmissionFileLocalStore $store,
        array $ids,
        Closure $work,
        ?CompletionReleaseFence $fence = null,
    ): mixed {
        self::assertEntry();
        if ($store->coordinationOnly()) {
            throw new SubmissionFileException(SubmissionFileFailure::IoForbidden);
        }
        $frame = $fence?->frameForStripes();
        $control = new \stdClass();
        if ($frame !== null) {
            $frame->startStripes($control, $ids);
        }
        $ids = array_values(array_unique($ids));
        $stripes = [];
        foreach ($ids as $id) {
            $stripes[] = hexdec(substr(hash('sha256', $id), 0, 4)) % SubmissionFileConfiguration::STRIPES;
        }
        if ($frame !== null) {
            $stripes[] = CompletionReleaseManifest::coordinate($frame->frameId, $frame->targetBinding);
        }
        $stripes = array_values(array_unique($stripes));
        sort($stripes, SORT_NUMERIC);

        return self::runCohort($store, $ids, $stripes, $work, $frame, $control);
    }

    /** Recovery checks a recorded cohort; it never exposes a file lease or accepts a work callback. */
    public static function recover(CompletionReleaseManifest $manifest): CompletionReleaseProof
    {
        self::assertEntry();
        $manifest = CompletionReleaseManifest::fromRecord($manifest->record());
        $store = SubmissionFileLocalStore::openExisting(SubmissionFileConfiguration::backend(), $manifest->backend);

        return self::runCohort($store, [], $manifest->stripes, null, null, new \stdClass(), $manifest);
    }

    public static function assertReleaseProof(CompletionReleaseProof $proof, CompletionReleaseManifest $expected): void
    {
        if (self::$releaseProofs === null || !isset(self::$releaseProofs[$proof])
            || !hash_equals(self::$releaseProofs[$proof], $expected->binding())
            || !hash_equals($proof->manifest->binding(), $expected->binding())) {
            throw new SubmissionFileException(SubmissionFileFailure::IoForbidden);
        }
    }

    private static function runCohort(
        SubmissionFileLocalStore $store,
        array $ids,
        array $stripes,
        ?Closure $work,
        ?CompletionReleaseFrame $frame,
        object $control,
        ?CompletionReleaseManifest $recovery = null,
    ): mixed {
        $handles = [];
        $lease = null;
        $manifest = null;
        $failure = null;
        $boundaryFailure = null;
        $result = null;
        try {
            foreach ($stripes as $stripe) {
                $handle = $store->openStripe($stripe);
                $handles[$stripe] = $handle;
                if (!flock($handle, LOCK_EX | LOCK_NB)) {
                    throw new SubmissionFileException(SubmissionFileFailure::Busy);
                }
                $store->assertStripe($stripe, $handle);
            }
            $lease = new self($handles, $ids, $store, $frame);
            self::$active = $lease;
            if ($recovery !== null) {
                $store->assertBackendIdentity($recovery->backend);
                $manifest = $recovery;
            } elseif ($frame !== null) {
                $manifest = new CompletionReleaseManifest(
                    $frame->frameId, $frame->targetBinding, $store->backendIdentity(),
                    CompletionReleaseManifest::canonicalIds($ids), $stripes,
                );
                $frame->held($control, $lease, $manifest);
            }
            if ($work !== null) {
                $result = $work($lease);
            }
        } catch (Throwable $exception) {
            $failure = $exception;
        } finally {
            if ($lease !== null) {
                $lease->open = false;
            }
            if ($manifest !== null) {
                try {
                    self::assertOutside();
                    $store->assertBackendIdentity($manifest->backend);
                    foreach ($handles as $stripe => $handle) {
                        $store->assertStripe($stripe, $handle);
                    }
                } catch (Throwable $exception) {
                    $boundaryFailure = $exception;
                }
            }
            $release = SubmissionFileReleaseReport::close($handles);
            if ($manifest !== null && $release->confirmed() && $boundaryFailure === null) {
                try {
                    $store->assertBackendIdentity($manifest->backend);
                } catch (Throwable $exception) {
                    $boundaryFailure = $exception;
                }
            }
            if (!$release->confirmed() || $boundaryFailure !== null) {
                // Retain this same closed/uncertain owner; do not allow another cohort in this process.
                self::$active = $lease ?? new self($handles, [], $store);
                self::$active->open = false;
            } else {
                self::$active = null;
            }
            $proof = null;
            if ($manifest !== null && $release->confirmed() && $boundaryFailure === null) {
                $proof = new CompletionReleaseProof($manifest, $recovery !== null, $release);
                self::$releaseProofs ??= new WeakMap();
                self::$releaseProofs[$proof] = $manifest->binding();
            }
            if ($frame !== null) {
                $frame->stripeRelease($control, $release, $boundaryFailure, $proof);
            }
            if (!$release->confirmed() || $boundaryFailure !== null) {
                throw new SubmissionFileReleaseException($release, $boundaryFailure, $failure);
            }
        }
        if ($failure !== null) {
            throw $failure;
        }
        if ($recovery !== null) {
            return $proof ?? throw new SubmissionFileException(SubmissionFileFailure::IoForbidden);
        }

        return $result;
    }

    public function assertCompletionFrame(CompletionReleaseFrame $frame): void
    {
        if (!$this->open || self::$active !== $this || $this->completionFrame !== $frame || $this->io) {
            throw new SubmissionFileException(SubmissionFileFailure::IoForbidden);
        }
    }

    public function assertHeld(string $id): void
    {
        if (!$this->open || self::$active !== $this || !in_array($id, $this->ids, true)) {
            throw new SubmissionFileException(SubmissionFileFailure::IoForbidden);
        }
    }

    public function backendBinding(): string
    {
        if (!$this->open || self::$active !== $this || $this->io) {
            throw new SubmissionFileException(SubmissionFileFailure::IoForbidden);
        }

        return $this->store->binding;
    }

    public function outsideRoots(Closure $work): mixed
    {
        self::assertOutside();
        if (!$this->open || self::$active !== $this || $this->io) {
            throw new SubmissionFileException(SubmissionFileFailure::IoForbidden);
        }
        $this->io = true;
        try {
            return $work();
        } finally {
            $this->io = false;
        }
    }

    public function assertIo(string $id): void
    {
        self::assertOutside();
        $this->assertHeld($id);
        if (!$this->io) {
            throw new SubmissionFileException(SubmissionFileFailure::IoForbidden);
        }
        foreach ($this->handles as $stripe => $handle) {
            $this->store->assertStripe($stripe, $handle);
        }
    }

    public function __serialize(): array
    {
        throw new LogicException('Native file stripes cannot be serialized.');
    }
}
