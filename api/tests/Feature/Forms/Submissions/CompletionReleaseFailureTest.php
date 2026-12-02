<?php

namespace Tests\Feature\Forms\Submissions;

use App\Service\Forms\Submissions\Files\CompletionReleaseState;
use App\Service\Forms\Submissions\Files\CompletionWriteObservation;
use App\Service\Forms\Submissions\Files\SubmissionFileAdoption;
use App\Service\Forms\Submissions\Files\SubmissionFileConfiguration;
use App\Service\Forms\Submissions\Files\SubmissionFileException;
use App\Service\Forms\Submissions\Files\SubmissionFileFailure;
use App\Service\Forms\Submissions\Files\SubmissionFileReleaseException;
use App\Service\Forms\Submissions\Files\SubmissionFileReleaseReport;
use App\Service\Forms\Submissions\Files\SubmissionFileSource;
use App\Service\Forms\Submissions\Files\SubmissionFileStaging;
use App\Service\Forms\Submissions\Files\SubmissionFileStripes;
use Closure;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use ReflectionProperty;
use Ramsey\Uuid\Uuid;
use Tests\Helpers\SubmissionFiles;
use Tests\TestCase;
use Tests\TestHelpers\McpCommittedDatabase;

/** Native release uncertainty deliberately poisons its process; never reset that guard for a test. */
final class CompletionReleaseFailureTest extends TestCase
{
    use McpCommittedDatabase;

    private function runInIsolatedProcess(Closure $work): void
    {
        $pid = pcntl_fork();
        $this->assertNotSame(-1, $pid, 'Unable to fork isolated completion-release process.');
        if ($pid === 0) {
            try {
                $work();
                exit(0);
            } catch (\Throwable $throwable) {
                fwrite(STDERR, $throwable::class.': '.$throwable->getMessage()."\n".$throwable->getTraceAsString()."\n");
                exit(1);
            }
        }

        pcntl_waitpid($pid, $status);
        $this->assertTrue(pcntl_wifexited($status), 'Isolated completion-release process did not exit normally.');
        $this->assertSame(0, pcntl_wexitstatus($status), 'Isolated completion-release process failed; see STDERR above.');
    }

    public function test_replacing_a_path_while_the_real_producer_holds_its_old_descriptor_cannot_yield_a_proof(): void
    {
        $this->runInIsolatedProcess(function (): void {
        SubmissionFiles::configure();
        $root = config('submission-files.root');
        [$actor, , $form, $row] = SubmissionFiles::fixture();
        $staging = app(SubmissionFileStaging::class);
        $target = SubmissionFiles::target($actor, $form, $row);
        $fence = $staging->issueCompletionReleaseFence($target);
        $retained = $root.'-retained-stripe';
        $manualReleases = [];
        try {
            $staging->withPrepared($target, [], function ($scope, $form, $current) use ($staging, $fence, $root, $retained, &$manualReleases): void {
                $manifest = $staging->heldCompletionRelease($fence);
                $lease = (new ReflectionProperty(SubmissionFileStripes::class, 'active'))->getValue();
                $handles = (new ReflectionProperty(SubmissionFileStripes::class, 'handles'))->getValue($lease);
                $stripe = $manifest->stripes[0];
                DB::afterCommit(function () use ($handles, $stripe, $manifest, $root, $retained, &$manualReleases): void {
                    $this->assertSame(0, DB::transactionLevel());
                    $actual = fstat($handles[$stripe]);
                    $this->assertSame(array_slice($manifest->backend->stripes[$stripe], 0, 2), [$actual['dev'], $actual['ino']]);
                    $path = $root.'/locks/'.$stripe;
                    $this->assertTrue(rename($path, $retained));
                    $this->assertTrue(touch($path));
                    $this->assertTrue(chmod($path, 0600));
                    $replacementSlot = count($manualReleases);
                    $manualReleases[$replacementSlot] = null;
                    $replacement = fopen($path, 'r+b');
                    try {
                        $this->assertTrue(flock($replacement, LOCK_EX | LOCK_NB));
                    } finally {
                        $release = SubmissionFileReleaseReport::close([$stripe => $replacement]);
                        $manualReleases[$replacementSlot] = $release;
                        $this->assertTrue($release->handles[0]->unlockSucceeded);
                        $this->assertTrue($release->handles[0]->closeSucceeded);
                        $this->assertTrue($release->confirmed());
                    }
                    $contenderSlot = count($manualReleases);
                    $manualReleases[$contenderSlot] = null;
                    $contender = fopen($retained, 'r+b');
                    try {
                        $this->assertFalse(flock($contender, LOCK_EX | LOCK_NB));
                    } finally {
                        $release = SubmissionFileReleaseReport::close([$stripe => $contender]);
                        $manualReleases[$contenderSlot] = $release;
                        $this->assertTrue($release->handles[0]->unlockSucceeded);
                        $this->assertTrue($release->handles[0]->closeSucceeded);
                        $this->assertTrue($release->confirmed());
                    }
                });
                $current->update(['data' => ['answer' => 'Committed before path replacement']]);
            }, $fence);
            $this->fail('A replacement free inode is not the producer release record.');
        } catch (SubmissionFileReleaseException $failure) {
            $this->assertNull($failure->workFailure);
            foreach ($manualReleases as $release) {
                $this->assertInstanceOf(SubmissionFileReleaseReport::class, $release);
                $this->assertCount(1, $release->handles);
                $this->assertTrue($release->confirmed());
            }
            $this->assertTrue($failure->release->confirmed());
            $this->assertInstanceOf(SubmissionFileException::class, $failure->boundaryFailure);
            $this->assertSame(SubmissionFileFailure::Tampered, $failure->boundaryFailure->failure);
            $observed = $staging->completionReleaseDisposition($fence);
            $this->assertSame(CompletionReleaseState::Unknown, $observed->releaseState);
            $this->assertSame(CompletionWriteObservation::CommitObserved, $observed->writeObservation);
            $this->assertSame('Committed before path replacement', $row->fresh()->data['answer']);
            try {
                $staging->completionReleaseProof($fence);
                $this->fail('Unknown release must not yield a proof.');
            } catch (SubmissionFileException) {
                $this->assertTrue(true);
            }
        }
        // Unknown disposition deliberately retains this private fixture and its displaced inode.
        });
    }

    public function test_committed_write_and_unknown_release_attempt_every_close_without_a_proof(): void
    {
        $this->runInIsolatedProcess(function (): void {
        SubmissionFiles::configure();
        $root = config('submission-files.root');
        [$actor, , $form, $row] = SubmissionFiles::fixture();
        $staging = app(SubmissionFileStaging::class);
        $target = SubmissionFiles::target($actor, $form, $row);
        $first = $staging->prepare($target->field('upload'), SubmissionFileSource::upload(UploadedFile::fake()->createWithContent('first.txt', 'first')));
        $firstStripe = hexdec(substr(hash('sha256', $first->id), 0, 4)) % SubmissionFileConfiguration::STRIPES;
        $otherId = null;
        for ($i = 1; $i <= 4096; $i++) {
            $candidate = sprintf('10000000-0000-4000-8000-%012x', $i);
            if (hexdec(substr(hash('sha256', $candidate), 0, 4)) % SubmissionFileConfiguration::STRIPES !== $firstStripe) {
                $otherId = $candidate;
                break;
            }
        }
        $this->assertNotNull($otherId);
        $sequence = [$otherId, '8a0f6e67-3e02-4fbb-9e5a-62a814c19ae0'];
        Str::createUuidsUsing(function () use (&$sequence) {
            return Uuid::fromString(array_shift($sequence) ?? throw new \LogicException('Unexpected fixture UUID request.'));
        });
        try {
            $second = $staging->prepare($target->field('upload'), SubmissionFileSource::upload(UploadedFile::fake()->createWithContent('second.txt', 'second')));
        } finally {
            Str::createUuidsNormally();
        }
        $files = [$first, $second];
        $fence = $staging->issueCompletionReleaseFence($target);
        $handles = [];
        $closedStripe = null;
        try {
            $staging->withPrepared($target, $files, function ($scope, $form, $current, SubmissionFileAdoption $adoption) use ($files, $target, &$handles, &$closedStripe): void {
                foreach ($files as $file) {
                    $adoption->attach($scope, $current, $target->field('upload'), $file);
                }
                $current->update(['data' => ['upload' => array_map(fn ($file) => $file->reference(), $files)]]);
                $lease = (new ReflectionProperty(SubmissionFileStripes::class, 'active'))->getValue();
                $handles = (new ReflectionProperty(SubmissionFileStripes::class, 'handles'))->getValue($lease);
                $this->assertGreaterThanOrEqual(2, count($handles));
                $closedStripe = array_key_last($handles);
                // Negative fault injection into a real held descriptor, never a fake positive lease.
                $this->assertTrue(fclose($handles[$closedStripe]));
            }, $fence);
            $this->fail('An unknown release must not return a normal result.');
        } catch (SubmissionFileReleaseException $failure) {
            $this->assertCount(count($handles), $failure->release->handles);
            foreach ($failure->release->handles as $entry) {
                $this->assertFalse(is_resource($handles[$entry->stripe]));
                if ($entry->stripe === $closedStripe) {
                    $this->assertFalse($entry->unlockSucceeded);
                    $this->assertFalse($entry->closeSucceeded);
                    $this->assertNotNull($entry->unlockFailure);
                    $this->assertNotNull($entry->closeFailure);
                } else {
                    $this->assertTrue($entry->confirmed());
                }
            }
            $observed = $staging->completionReleaseDisposition($fence);
            $this->assertSame(CompletionReleaseState::Unknown, $observed->releaseState);
            $this->assertSame(CompletionWriteObservation::CommitObserved, $observed->writeObservation);
            $this->assertTrue($observed->callbackReturned);
            $this->assertTrue($observed->rootedWriteReturned);
            $this->assertTrue($observed->invocationEnded);
            $this->assertSame($row->submission_revision + 1, $row->fresh()->submission_revision);
            try {
                $staging->completionReleaseProof($fence);
                $this->fail('Unknown release must not yield a proof.');
            } catch (SubmissionFileException) {
                $this->assertNotNull((new ReflectionProperty(SubmissionFileStripes::class, 'active'))->getValue());
            }
        } finally {
            $this->assertStringStartsWith(storage_path('framework/testing/native-files-'), $root);
        }
        });
    }
}
