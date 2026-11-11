<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Relations\Relation;

/**
 * Automatic submission retention.
 *
 * Opt-in per form: with no window configured {@see cutoff} returns null and
 * nothing is ever purged, so the default remains "keep forever". The control
 * exists because Israel's Privacy Protection Law amendment 13 obliges the data
 * controller — Formy's customer — to stop holding personal data once its
 * purpose is served, and because uploads otherwise accumulate against the
 * workspace storage quota with no automatic relief.
 *
 * Signed submissions and submissions backing a Morning tax document are never
 * purged regardless of the configured window; see
 * {@see SubmissionRetentionExemptions} for why.
 */
class SubmissionRetentionService
{
    public function __construct(
        private DeleteFormSubmission $deleteSubmission,
        private SubmissionRetentionExemptions $exemptions
    ) {
    }

    public function cutoff(Form $form, ?CarbonInterface $reference = null): ?CarbonImmutable
    {
        $value = $form->submission_retention_value;
        $unit = $form->submission_retention_unit;

        if (!$value || !in_array($unit, Form::SUBMISSION_RETENTION_UNITS, true)) {
            return null;
        }

        $reference = CarbonImmutable::instance($reference ?? now());

        return match ($unit) {
            'day' => $reference->subDays($value),
            'week' => $reference->subWeeks($value),
            'month' => $reference->subMonthsNoOverflow($value),
            'year' => $reference->subYearsNoOverflow($value),
        };
    }

    public function countExpired(Form $form, ?CarbonInterface $reference = null): int
    {
        $cutoff = $this->cutoff($form, $reference);

        if (!$cutoff) {
            return 0;
        }

        return $this->expiredQuery($form, $cutoff)->count();
    }

    /**
     * How many submissions the window covers but the exemptions protect.
     *
     * Surfaced in the editor so an owner who set a 30-day window on a contract
     * form understands why the signed responses are still there, rather than
     * concluding retention is broken.
     */
    public function countExempt(Form $form, ?CarbonInterface $reference = null): int
    {
        $cutoff = $this->cutoff($form, $reference);

        if (!$cutoff) {
            return 0;
        }

        return $this->exemptions
            ->constrainToProtected($form->submissions()->where('updated_at', '<=', $cutoff))
            ->count();
    }

    public function purge(Form $form, ?CarbonInterface $reference = null): int
    {
        $cutoff = $this->cutoff($form, $reference);

        if (!$cutoff) {
            return 0;
        }

        $submissionIds = $this->expiredQuery($form, $cutoff)
            ->select('id')
            ->lazyById(100)
            ->map(fn (FormSubmission $submission) => $submission->id);

        return $this->deleteSubmission->purgeExpired(
            $form,
            $submissionIds,
            $reference ?? now(),
        );
    }

    /**
     * Submissions past the window that are not protected.
     */
    private function expiredQuery(Form $form, CarbonInterface $cutoff): Builder|Relation
    {
        return $this->exemptions->excludeProtected(
            $form->submissions()->where('updated_at', '<=', $cutoff)
        );
    }
}
