<?php

declare(strict_types=1);

namespace App\Services\Pdf;

use App\Models\Forms\FormSubmission;
use Illuminate\Support\Facades\Storage;

/**
 * Is a stored submission PDF still telling the truth?
 *
 * The artifact is written once, when the response lands. For a document that
 * then goes round a signing chain that is the version *before* anybody
 * approved it — so an owner who downloads it after the chain completes gets a
 * PDF with none of the signatures that are the whole point of the round-trip,
 * and no amount of waiting fixes it, because nothing re-renders.
 *
 * Freshness is judged against the document *and* its chain: a participant
 * signing does not necessarily touch the submission row (one approver in a
 * parallel group leaves `current_routing_order` exactly where it was), so
 * comparing against `submissions.updated_at` alone would still serve a PDF
 * that is missing a signature.
 */
final class SubmissionPdfFreshness
{
    /**
     * How far apart the two clocks can read for the same instant.
     *
     * The comparison below is between a filesystem timestamp and a database
     * timestamp. Both are whole seconds, and they are sampled at different
     * moments by different subsystems: the row is saved first and the object
     * written immediately after, so a write that happens to straddle a second
     * boundary lands with an mtime one second *behind* the row it was rendered
     * from. Compared strictly, that artifact reads as stale the moment it is
     * written, and every download after it starts a headless browser to
     * produce a file already sitting on disk.
     *
     * A second of tolerance costs almost nothing in the other direction: a
     * change made within the same second as the render is already treated as
     * current, because equal timestamps are not "less than". This widens that
     * existing blind spot from one second to two, which no signing chain can
     * act inside — a participant has to receive an email and open a link.
     */
    private const CLOCK_SKEW_SECONDS = 1;

    public static function isStale(FormSubmission $submission, string $disk, string $path): bool
    {
        if ($path === '' || ! Storage::disk($disk)->exists($path)) {
            return true;
        }

        $renderedAt = Storage::disk($disk)->lastModified($path);

        return $renderedAt + self::CLOCK_SKEW_SECONDS < self::lastChangedAt($submission);
    }

    /**
     * The most recent moment anything that appears in the PDF changed.
     */
    public static function lastChangedAt(FormSubmission $submission): int
    {
        $changedAt = $submission->updated_at?->getTimestamp() ?? 0;

        // Only the current revision. A superseded round's rows are frozen and
        // can never make the current document out of date.
        $participantChangedAt = $submission->participants()
            ->where('revision', $submission->revision)
            ->max('updated_at');

        if ($participantChangedAt !== null) {
            $changedAt = max($changedAt, strtotime((string) $participantChangedAt) ?: 0);
        }

        return $changedAt;
    }
}
