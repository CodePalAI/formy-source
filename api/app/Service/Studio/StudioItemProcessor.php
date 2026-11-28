<?php

namespace App\Service\Studio;

use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioDocumentVersion;
use App\Models\Studio\StudioRun;
use App\Models\Studio\StudioRunItem;
use App\Service\Studio\Engine\DocsEngineClient;
use App\Service\Studio\Engine\DocsEngineException;
use App\Service\Studio\Engine\EngineFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * One document through the plan: match, decide, apply, grade, store.
 *
 * Shared by the preview (three samples, outputs kept beside the run) and the
 * run itself (every output becomes a new version, waiting for approval).
 * Keyed by `(base_version_sha256, plan_hash)`: the same file under the same
 * plan is processed once, so a preview's result is reused by the run, and a
 * job delivered twice finds its item already done.
 *
 * The original is never touched. A red grade or an unchanged document keeps
 * the base version and creates nothing.
 */
class StudioItemProcessor
{
    public function __construct(
        private DocsEngineClient $engine,
        private StudioDecisionMapper $decisions,
        private StudioVersioning $versioning,
        private StudioStorage $storage,
        private StudioAssets $assets,
        private StudioReview $review,
        private StudioTextAnalyzer $analyzer,
    ) {
    }

    public static function idempotencyKey(StudioDocumentVersion $base, string $planHash): string
    {
        return hash('sha256', $base->sha256 . '|' . $planHash);
    }

    /**
     * The seconds a document job may run (its `$timeout`), and the margin
     * kept before it: every engine call is given only what is left of it,
     * so a slow document fails as a timeout instead of the worker being
     * killed mid-call.
     */
    public const BUDGET_SECONDS = 290;

    private const MARGIN_SECONDS = 10;

    private const ENGINE_MAX_SECONDS = 270;

    /** When a job that starts now must be done with its document(s). */
    public static function deadline(): float
    {
        return self::clock() + self::BUDGET_SECONDS - self::MARGIN_SECONDS;
    }

    /** Seconds now, from the app's clock (which tests can move). */
    public static function clock(): float
    {
        return now()->getTimestampMs() / 1000;
    }

    /** What an engine call may take before the deadline. */
    public static function left(float $deadline): int
    {
        return (int) max(1, min(self::ENGINE_MAX_SECONDS, floor($deadline - self::clock())));
    }

    public function process(StudioRunItem $item, ?float $deadline = null): StudioRunItem
    {
        $deadline ??= self::deadline();
        $run = $item->run;
        $document = $item->document;
        $base = $item->baseVersion ?? $document?->currentVersion;

        if ($run === null || $document === null || $base === null) {
            return $this->fail($item, trans('studio.document.version_not_found', [], 'he'));
        }

        $planHash = (string) ($item->is_preview ? $run->plan_hash : ($run->approved_plan_hash ?? $run->plan_hash));
        $key = self::idempotencyKey($base, $planHash);
        $item->forceFill(['base_version_id' => $base->id, 'idempotency_key' => $key])->save();

        if (! $item->is_preview && ($reused = $this->reusePreview($run, $item, $document, $base, $key)) !== null) {
            return $reused;
        }

        $file = EngineFile::fromVersion($base, StudioStorage::safeFilename($document->original_filename, $base->format));
        $assets = $this->assets->forWorkspace((int) $run->workspace_id);
        $plan = StudioAssets::sendable(StudioPlan::executable((array) $run->plan), $assets);

        try {
            $match = $this->engine->match($file, $plan, $assets, self::left($deadline));
            $decided = $this->decisions->decide($run, $document->id, (array) $run->plan, (array) ($match['matches'] ?? []), $deadline);
            $result = $this->engine->apply($file, $plan, $decided['decisions'], $assets, self::left($deadline));
        } catch (DocsEngineException $exception) {
            return $this->fail($item, $exception->userMessage(), [
                'engine_error' => $exception->errorCode,
                'reason_codes' => [$exception->errorCode === 'timeout' ? 'timeout' : 'engine_error'],
            ]);
        }

        return $this->record($run, $item, $document, $base, $result, $decided);
    }

    /**
     * @param  array{decisions: array<string, string>, records: list<array<string, mixed>>, legal_kept: int, undecided_kept: int}  $decided
     */
    private function record(StudioRun $run, StudioRunItem $item, StudioDocument $document, StudioDocumentVersion $base, array $result, array $decided): StudioRunItem
    {
        $changed = (bool) ($result['changed'] ?? false);
        $qa = $this->withArabicLeft($this->withVavKept($this->qa($result, $decided), $run, $base), $run, $base, $changed);
        $output = $this->decode($result['output_b64'] ?? null);
        $format = in_array($result['output_format'] ?? null, StudioDocument::FORMATS, true) ? $result['output_format'] : $base->format;
        $changes = $this->changes($result, $decided['records']);

        $attributes = [
            'qa' => $qa,
            'changes' => $changes,
            'decisions' => $decided['records'],
            'preview_paths' => $this->previews($run, $item, $result),
            'finished_at' => now(),
            'error' => null,
        ];

        if ($qa['grade'] === StudioRunItem::GRADE_RED) {
            return $this->finish($item, $attributes + ['status' => StudioRunItem::STATUS_RED, 'grade' => StudioRunItem::GRADE_RED]);
        }

        if (! $changed || $output === null) {
            return $this->finish($item, $attributes + [
                'status' => StudioRunItem::STATUS_UNCHANGED,
                'grade' => $qa['grade'] === StudioRunItem::GRADE_YELLOW ? StudioRunItem::GRADE_YELLOW : null,
            ]);
        }

        $status = $qa['grade'] === StudioRunItem::GRADE_GREEN ? StudioRunItem::STATUS_GREEN : StudioRunItem::STATUS_YELLOW;

        if ($item->is_preview) {
            $path = $this->storage->outputPath($run, $item, StudioStorage::safeFilename($document->original_filename, $format));
            $this->storage->put($path, $output);

            return $this->finish($item, $attributes + ['status' => $status, 'grade' => $qa['grade'], 'output_path' => $path]);
        }

        $version = $this->versioning->createVersion($document, $base, $output, $format, $run, null, $document->original_filename);
        $item = $this->finish($item, $attributes + ['status' => $status, 'grade' => $qa['grade'], 'result_version_id' => $version->id]);

        if ($status === StudioRunItem::STATUS_GREEN && $run->option('auto_approve_green', false)) {
            $this->review->approve($item, null);
        }

        return $item->fresh();
    }

    /**
     * A preview of the same version under the same plan already holds the
     * answer; the run takes it instead of asking the engine again.
     */
    private function reusePreview(StudioRun $run, StudioRunItem $item, StudioDocument $document, StudioDocumentVersion $base, string $key): ?StudioRunItem
    {
        $preview = StudioRunItem::query()
            ->where('run_id', $run->id)
            ->where('document_id', $document->id)
            ->where('is_preview', true)
            ->where('idempotency_key', $key)
            ->whereIn('status', [StudioRunItem::STATUS_GREEN, StudioRunItem::STATUS_YELLOW, StudioRunItem::STATUS_UNCHANGED])
            ->first();

        if ($preview === null) {
            return null;
        }

        $qa = (array) $preview->qa;
        $qa['notes_he'] = array_values(array_unique(array_merge((array) ($qa['notes_he'] ?? []), [trans('studio.qa.reused_preview', [], 'he')])));
        $attributes = [
            'qa' => $qa,
            'changes' => $preview->changes,
            'decisions' => $preview->decisions,
            'preview_paths' => $preview->preview_paths,
            'finished_at' => now(),
            'error' => null,
        ];

        if ($preview->status === StudioRunItem::STATUS_UNCHANGED) {
            return $this->finish($item, $attributes + ['status' => StudioRunItem::STATUS_UNCHANGED, 'grade' => $preview->grade]);
        }

        if (! $this->storage->exists($preview->output_path)) {
            return null;
        }

        $format = strtolower(pathinfo((string) $preview->output_path, PATHINFO_EXTENSION));
        $version = $this->versioning->createVersion(
            $document,
            $base,
            $this->storage->get($preview->output_path),
            in_array($format, StudioDocument::FORMATS, true) ? $format : $base->format,
            $run,
            null,
            $document->original_filename,
        );

        $item = $this->finish($item, $attributes + [
            'status' => $preview->status,
            'grade' => $preview->grade,
            'result_version_id' => $version->id,
        ]);

        if ($item->status === StudioRunItem::STATUS_GREEN && $run->option('auto_approve_green', false)) {
            $this->review->approve($item, null);
        }

        return $item->fresh();
    }

    /**
     * The engine's grade, lowered to yellow when this document kept an
     * occurrence that is waiting for a person (legal text under "review",
     * or a reference the model was unsure about). A document the engine
     * found nothing to change in (`unchanged`, engine 0.4+) has no grade.
     *
     * @return array<string, mixed>
     */
    private function qa(array $result, array $decided): array
    {
        $engineQa = is_array($result['qa'] ?? null) ? $result['qa'] : [];
        $grade = in_array($engineQa['grade'] ?? null, [StudioRunItem::GRADE_GREEN, StudioRunItem::GRADE_YELLOW, StudioRunItem::GRADE_RED], true)
            ? $engineQa['grade']
            : null;
        $nothingToChange = ($engineQa['grade'] ?? null) === 'unchanged' && ! ($result['changed'] ?? false);
        $reasons = array_values(array_filter((array) ($engineQa['reasons_he'] ?? []), 'is_string'));

        $codes = StudioReasonCodes::fromEngine($result);

        if ($grade === null && ! $nothingToChange) {
            $grade = StudioRunItem::GRADE_YELLOW;
            $reasons[] = trans('studio.qa.missing_grade', [], 'he');
            $codes[] = 'engine_error';
        }

        if ($decided['legal_kept'] > 0) {
            $reasons[] = trans_choice('studio.qa.legal_kept', $decided['legal_kept'], ['count' => $decided['legal_kept']], 'he');
            $codes[] = 'legal_review';
        }
        if ($decided['undecided_kept'] > 0) {
            $reasons[] = trans_choice('studio.qa.undecided_kept', $decided['undecided_kept'], ['count' => $decided['undecided_kept']], 'he');
            $codes[] = 'review_needed';
        }
        // An occurrence the engine would change only on a decision, and got
        // none, stays as it was; the engine reports it without lowering its
        // grade, so the document still waits for a person.
        $pending = count(array_filter((array) ($result['skipped'] ?? []), static fn ($skip) => is_array($skip) && ($skip['reason_code'] ?? null) === 'needs_decision'));
        // A full old name the engine could not edit as one (engine 0.5.2:
        // glued to a URL, spelled another way, cut at a line end) says so on
        // the document's row, in the engine's words.
        foreach ((array) ($result['skipped'] ?? []) as $skip) {
            if (is_array($skip) && ($skip['reason_code'] ?? null) === 'name_unedited' && ($reason = StudioEngineText::skip($skip)) !== null && $reason !== '') {
                $reasons[] = $reason;
            }
        }
        if ($pending > 0) {
            $reasons[] = trans_choice('studio.qa.pending_decision', $pending, ['count' => $pending], 'he');
            $codes[] = 'review_needed';
        }
        if (in_array($grade, [StudioRunItem::GRADE_GREEN, null], true) && ($decided['legal_kept'] + $decided['undecided_kept'] + $pending) > 0) {
            $grade = StudioRunItem::GRADE_YELLOW;
        }
        if ($grade === StudioRunItem::GRADE_RED) {
            $reasons[] = trans('studio.qa.original_kept', [], 'he');
        }
        if (! ($result['changed'] ?? false) && $reasons === []) {
            $reasons[] = trans('studio.qa.no_changes', [], 'he');
        }

        return StudioEngineText::qa([
            'grade' => $grade,
            'reasons_he' => array_values(array_unique($reasons)),
            'reason_codes' => StudioReasonCodes::unique($codes),
            // The engine's own codes, as sent, for tracing a code above to its cause.
            'engine_reason_codes' => array_values(array_filter([...(array) ($engineQa['reason_codes'] ?? []), ...(array) ($engineQa['note_codes'] ?? [])], 'is_string')),
            // What the engine noticed without lowering the grade, e.g. a fallback font.
            'notes_he' => array_values(array_filter((array) ($engineQa['notes_he'] ?? []), 'is_string')),
            'checks' => array_values(array_map(static fn ($check) => [
                'id' => (string) ($check['id'] ?? ''),
                'ok' => (bool) ($check['ok'] ?? $check['passed'] ?? false),
                // Hebrew only: a check's `detail` is the engine's English diagnostics.
                'label_he' => (string) ($check['detail_he'] ?? $check['label_he'] ?? ''),
            ], array_filter((array) ($engineQa['checks'] ?? []), 'is_array'))),
            'engine_version' => $result['engine_version'] ?? null,
            'skipped' => array_values(array_map(static fn ($skip) => [
                'occurrence_id' => $skip['occurrence_id'] ?? null,
                'rule_id' => $skip['rule_id'] ?? null,
                'reason' => $skip['reason'] ?? null,
                'reason_he' => $skip['reason_he'] ?? null,
                'reason_code' => $skip['reason_code'] ?? null,
                'unedited' => $skip['unedited'] ?? null,
            ], array_filter((array) ($result['skipped'] ?? []), 'is_array'))),
        ]);
    }

    /**
     * A rename of a name opening with a consonantal ו, on an engine that
     * reads it only as written: its other spelling in this document stays as
     * it was, and the document waits for a person (never green).
     *
     * @param  array<string, mixed>  $qa
     * @return array<string, mixed>
     */
    private function withVavKept(array $qa, StudioRun $run, StudioDocumentVersion $base): array
    {
        $renames = array_filter((array) ($run->plan['rules'] ?? []), static fn ($rule) => is_array($rule) && ($rule['type'] ?? null) === 'rename_entity'
            && ($rule['enabled'] ?? false) && ($rule['language'] ?? 'he') === 'he' && StudioMorphology::vavDoubled((string) $rule['find'], (string) ($rule['morphology'] ?? StudioMorphology::DEFINITE)) !== null);
        $text = (string) $base->text_excerpt;
        if ($renames === [] || $text === '' || $this->engine->renamesEitherVav()) {
            return $qa;
        }

        $kept = 0;
        foreach ($renames as $rule) {
            foreach ($this->analyzer->matches($text, (string) $rule['find']) as $match) {
                $kept += StudioMorphology::otherVav($match['text'], (string) $rule['find'], (string) ($rule['morphology'] ?? StudioMorphology::DEFINITE)) ? 1 : 0;
            }
        }
        if ($kept === 0) {
            return $qa;
        }

        $qa['reasons_he'] = array_values(array_unique([...(array) ($qa['reasons_he'] ?? []), trans_choice('studio.qa.vav_kept', $kept, ['count' => $kept], 'he')]));
        $qa['reason_codes'] = StudioReasonCodes::unique([...(array) ($qa['reason_codes'] ?? []), 'review_needed']);
        if (in_array($qa['grade'] ?? null, [StudioRunItem::GRADE_GREEN, null], true)) {
            $qa['grade'] = StudioRunItem::GRADE_YELLOW;
        }

        return $qa;
    }

    /**
     * A form the run changed whose Hebrew said what a removal takes out,
     * while its Arabic still says it (the plan's `arabic_left` row), is never
     * green: the two languages now disagree. It waits for a person, and says
     * why. The fax plan graded t92655 and t92201 green with «…أو الفاكس…»
     * under the Hebrew it changed (A's gallery, October 23).
     *
     * @param  array<string, mixed>  $qa
     * @return array<string, mixed>
     */
    private function withArabicLeft(array $qa, StudioRun $run, StudioDocumentVersion $base, bool $changed): array
    {
        $text = (string) $base->text_excerpt;
        if (! $changed || ($qa['grade'] ?? null) === StudioRunItem::GRADE_RED || ! StudioArabic::has($text)) {
            return $qa;
        }

        foreach ((array) ($run->plan['unsupported'] ?? []) as $part) {
            $left = is_array($part) ? ($part['arabic_left'] ?? null) : null;
            if (! is_array($left)) {
                continue;
            }
            $hebrew = collect((array) ($left['items'] ?? []))->contains(fn ($item) => is_string($item) && $item !== ''
                && preg_match($this->analyzer->phraseRegex($item, 'he_prefixes'), $text) === 1);
            $arabic = collect((array) ($left['phrases'] ?? []))->contains(static fn ($phrase) => is_string($phrase) && StudioArabic::find($text, $phrase) !== []);
            if (! $hebrew || ! $arabic) {
                continue;
            }

            $qa['reasons_he'] = array_values(array_unique([...(array) ($qa['reasons_he'] ?? []), StudioHebrew::trans('studio.qa.arabic_left', ['phrase' => (string) $left['phrases'][0]])]));
            $qa['reason_codes'] = StudioReasonCodes::unique([...(array) ($qa['reason_codes'] ?? []), 'review_needed']);
            if (in_array($qa['grade'] ?? null, [StudioRunItem::GRADE_GREEN, null], true)) {
                $qa['grade'] = StudioRunItem::GRADE_YELLOW;
            }
        }

        return $qa;
    }

    /**
     * @param  list<array<string, mixed>>  $records
     * @return list<array<string, mixed>>
     */
    private function changes(array $result, array $records): array
    {
        $byOccurrence = collect($records)->keyBy('occurrence_id');

        return array_values(array_map(static function ($op) use ($byOccurrence) {
            $record = $byOccurrence->get($op['occurrence_id'] ?? null);

            return [
                'op_id' => $op['op_id'] ?? null,
                'occurrence_id' => $op['occurrence_id'] ?? null,
                'rule_id' => $op['rule_id'] ?? null,
                'type' => $op['type'] ?? null,
                'page' => isset($op['page']) ? (int) $op['page'] : null,
                'before' => $op['before'] ?? null,
                'after' => $op['after'] ?? null,
                'bbox' => is_array($op['bbox'] ?? null) ? array_values($op['bbox']) : null,
                'method' => $op['method'] ?? null,
                'font' => $op['font'] ?? null,
                'confidence' => $record['confidence'] ?? null,
                'context_class' => $record['context_class'] ?? null,
            ] + (is_string($op['placement'] ?? null) ? [
                // Where a new line went in a Word file, and the kinds of page it is not on.
                'placement' => $op['placement'],
                'not_on' => array_values(array_filter((array) ($op['not_on'] ?? []), 'is_string')),
            ] : []);
        }, array_filter((array) ($result['ops'] ?? []), 'is_array')));
    }

    /**
     * Store the before/after crops and work out where the edits sit in
     * them, as fractions of each image.
     *
     * @return list<array<string, mixed>>
     */
    private function previews(StudioRun $run, StudioRunItem $item, array $result): array
    {
        $pages = [];
        $ops = array_filter((array) ($result['ops'] ?? []), 'is_array');

        foreach (array_filter((array) ($result['previews'] ?? []), 'is_array') as $preview) {
            $page = (int) ($preview['page'] ?? 1);
            $entry = ['page' => $page, 'before' => null, 'after' => null, 'width' => null, 'height' => null, 'boxes' => []];

            foreach (['before', 'after'] as $kind) {
                $bytes = $this->decode($preview[$kind . '_b64'] ?? null);
                if ($bytes === null) {
                    continue;
                }
                $path = $this->storage->previewPath($run, $item, $kind, $page);
                $this->storage->put($path, $bytes);
                $entry[$kind] = $path;

                if ($entry['width'] === null && ($size = @getimagesizefromstring($bytes)) !== false) {
                    [$entry['width'], $entry['height']] = [$size[0], $size[1]];
                }
            }

            $entry['boxes'] = $this->boxes($preview, $page, $ops);
            $pages[] = $entry;
        }

        return $pages;
    }

    /**
     * Edit boxes as fractions of a crop. Taken as given when the engine sends
     * fractions; otherwise each op's PDF-point bbox is placed inside the
     * crop's own bbox.
     *
     * @param  array<int, array<string, mixed>>  $ops
     * @return list<array{x: float, y: float, w: float, h: float}>
     */
    private function boxes(array $preview, int $page, array $ops): array
    {
        if (is_array($preview['boxes'] ?? null)) {
            return array_values(array_filter(array_map(static fn ($box) => is_array($box) && isset($box['x'], $box['y'], $box['w'], $box['h'])
                ? ['x' => (float) $box['x'], 'y' => (float) $box['y'], 'w' => (float) $box['w'], 'h' => (float) $box['h']]
                : null, $preview['boxes'])));
        }

        $crop = $preview['bbox'] ?? $preview['clip'] ?? null;
        if (! is_array($crop) || count($crop) < 4) {
            return [];
        }

        [$x0, $y0, $x1, $y1] = array_map('floatval', array_values($crop));
        $width = $x1 - $x0;
        $height = $y1 - $y0;
        if ($width <= 0 || $height <= 0) {
            return [];
        }

        $clamp = static fn (float $value) => round(max(0.0, min(1.0, $value)), 4);
        $boxes = [];

        foreach ($ops as $op) {
            $box = $op['bbox'] ?? null;
            if ((int) ($op['page'] ?? 0) !== $page || ! is_array($box) || count($box) < 4) {
                continue;
            }

            [$bx0, $by0, $bx1, $by1] = array_map('floatval', array_values($box));
            $boxes[] = [
                'x' => $clamp(($bx0 - $x0) / $width),
                'y' => $clamp(($by0 - $y0) / $height),
                'w' => $clamp(($bx1 - $bx0) / $width),
                'h' => $clamp(($by1 - $by0) / $height),
            ];
        }

        return $boxes;
    }

    private function decode(mixed $b64): ?string
    {
        if (! is_string($b64) || $b64 === '') {
            return null;
        }

        $bytes = base64_decode($b64, true);

        return is_string($bytes) && $bytes !== '' ? $bytes : null;
    }

    /**
     * The item's result, written only while the item is still this job's to
     * finish: one the watchdog has already graded red (a job that outlived
     * its time) keeps that grade, as its run reported it.
     */
    private function finish(StudioRunItem $item, array $attributes): StudioRunItem
    {
        return DB::transaction(function () use ($item, $attributes) {
            $status = StudioRunItem::query()->whereKey($item->id)->lockForUpdate()->value('status');
            if ($status !== StudioRunItem::STATUS_PROCESSING) {
                return $item->refresh();
            }
            $item->forceFill($attributes)->save();

            return $item;
        });
    }

    private function fail(StudioRunItem $item, string $message, array $qa = []): StudioRunItem
    {
        return $this->finish($item, [
            'status' => StudioRunItem::STATUS_RED,
            'grade' => StudioRunItem::GRADE_RED,
            'error' => Str::limit($message, 990, ''),
            'qa' => $qa + [
                'grade' => StudioRunItem::GRADE_RED,
                'reasons_he' => [$message, trans('studio.qa.original_kept', [], 'he')],
                'reason_codes' => ['engine_error'],
                'checks' => [],
            ],
            'finished_at' => now(),
        ]);
    }
}
