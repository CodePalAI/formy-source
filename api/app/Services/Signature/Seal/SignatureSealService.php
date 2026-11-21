<?php

declare(strict_types=1);

namespace App\Services\Signature\Seal;

use App\Models\Forms\FormSubmission;
use App\Service\Forms\Submissions\SubmissionRevision;
use App\Service\Forms\Submissions\SubmissionTargetLock;
use Illuminate\Support\Facades\DB;
use RuntimeException;
use UnexpectedValueException;

/**
 * Calls the configured {@see SealProvider} and appends its reported outcome
 * to `meta.signature_evidence.seal`, without authenticating that report.
 *
 * Recorded completion is final. Provider requests run outside the row lock,
 * so adapters must also handle concurrent requests and retries idempotently.
 * Submissions without a signature or evidence bundle are left untouched.
 */
class SignatureSealService
{
    public function __construct(private readonly SealProvider $provider)
    {
    }

    /**
     * Seal the submission if eligible and not already sealed.
     *
     * @return array<string,string>|null The seal record written (or the existing
     *                                    one when already sealed), or null when
     *                                    nothing was eligible to seal.
     */
    public function apply(FormSubmission $submission): ?array
    {
        // A retry may carry a model loaded before another worker recorded success.
        $submission->refresh();
        if (! $submission->is_signed) {
            return null;
        }

        $meta = $submission->meta ?? [];
        $evidence = is_array($meta['signature_evidence'] ?? null) ? $meta['signature_evidence'] : null;
        if ($evidence === null) {
            return null;
        }

        $existing = is_array($evidence['seal'] ?? null) ? $evidence['seal'] : null;
        if (($existing['status'] ?? null) === SealResult::STATUS_SEALED) {
            return $existing;
        }

        $provider = $this->provider->name();
        $outcome = $this->provider->seal($submission);
        if ($outcome->provider !== $provider) {
            throw new UnexpectedValueException('Seal result provider does not match the configured provider.');
        }
        $result = $outcome->toArray();

        return DB::transaction(function () use ($submission, $evidence, $result) {
            $locked = SubmissionTargetLock::forId($submission->id);
            if ($locked === null) {
                throw new RuntimeException('Signature evidence target no longer exists.');
            }
            SubmissionRevision::check($locked, SubmissionRevision::parse($submission->submission_revision));
            $meta = $locked->meta ?? [];
            $current = $meta['signature_evidence'] ?? null;
            if (! is_array($current)) {
                throw new RuntimeException('Signature evidence disappeared while the provider was sealing it.');
            }
            if (! $locked->is_signed) {
                throw new RuntimeException('Submission is no longer signed after the seal provider responded.');
            }
            if (($current['seal']['status'] ?? null) === SealResult::STATUS_SEALED) {
                $submission->setRawAttributes($locked->getAttributes(), true);

                return $current['seal'];
            }
            $original = $evidence;
            unset($original['seal'], $current['seal']);
            if (FormSubmission::computeDocumentHash($original) !== FormSubmission::computeDocumentHash($current)) {
                throw new RuntimeException('Signature evidence changed while the provider was sealing it.');
            }
            $current['seal'] = $result;
            $meta['signature_evidence'] = $current;
            $locked->meta = $meta;
            $locked->save();
            $submission->setRawAttributes($locked->getAttributes(), true);

            return $result;
        });
    }
}
