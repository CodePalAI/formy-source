<?php

use App\Models\Forms\AI\AiFormCompletion;
use App\Models\Forms\Form;
use App\Service\AI\AiProvenance;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Give the AI history back to the forms it belongs to.
 *
 * `form_id` was added on 2026-08-29 and nothing filled it in for what came
 * before, so every form built with AI up to that date reports no AI history at
 * all. On the admin form page that is indistinguishable from a form somebody
 * typed out by hand, which is the opposite of what the panel is for.
 *
 * The link is rebuilt from block ids, not from timing. `FormBlueprintSanitizer`
 * stamps a server-side UUID on every block the model produces and that exact id
 * is what ends up in `forms.properties`, so an id in common is the same
 * identifier rather than a similar one. Completions that cannot be proved this
 * way are deliberately left unlinked: the admin page surfaces them as unproven
 * leads, which is a claim we can stand behind, and writing a guess into
 * `form_id` would make every future reader believe it was recorded at the time.
 *
 * Duplicated forms copy `properties` verbatim, ids included, so one completion
 * can match a form and all of its copies. Nothing is written in that case:
 * there is no fact in the data saying which one the author had open, and the
 * page grades each of them `matched` at read time anyway, which is true of
 * every one of them and claims nothing more.
 *
 * Re-runnable. It only ever fills a null, so a second run is a no-op.
 */
return new class () extends Migration {
    /** Rows per query while walking either table. */
    private const CHUNK = 500;

    /**
     * Stop collecting block ids past this many.
     *
     * A deploy must not be the thing that discovers an installation large
     * enough to exhaust memory here. Past the cap the backfill does less rather
     * than failing: the panel still grades unlinked rows at read time. Sized to
     * fit a normal CLI memory budget — a cap that only trips after the process
     * has already died is not a cap.
     */
    private const MAX_TRACKED_IDS = 250_000;

    public function up(): void
    {
        $completionsByBlockId = $this->indexOrphanedCompletions();

        if ($completionsByBlockId === []) {
            return;
        }

        $formByCompletion = $this->resolveOwningForms($completionsByBlockId);

        if ($formByCompletion === []) {
            return;
        }

        $this->writeLinks($formByCompletion);
    }

    /**
     * `form_id` is only ever filled where it was null, so there is nothing to
     * put back that this migration can distinguish from a link the application
     * recorded itself.
     */
    public function down(): void
    {
    }

    /**
     * Every block id an unlinked completion *produced*, pointing back at the
     * completions that produced it.
     *
     * Deliberately `result` only. A completion also carries the form it was
     * sent with, and those ids belong to whoever built that form — indexing
     * them would let a chat turn that changed nothing claim the fields it was
     * merely shown, which is the guess this migration refuses to write.
     *
     * @return array<string, list<int>>
     */
    private function indexOrphanedCompletions(): array
    {
        $index = [];
        $tracked = 0;

        AiFormCompletion::query()
            ->whereNull('form_id')
            ->select(['id', 'result'])
            ->orderBy('id')
            ->chunk(self::CHUNK, function ($completions) use (&$index, &$tracked) {
                foreach ($completions as $completion) {
                    foreach (AiProvenance::resultBlockIdsOf($completion) as $blockId) {
                        if (!isset($index[$blockId])) {
                            if ($tracked >= self::MAX_TRACKED_IDS) {
                                return false;
                            }
                            $index[$blockId] = [];
                            $tracked++;
                        }
                        $index[$blockId][] = (int) $completion->id;
                    }
                }

                return true;
            });

        return $index;
    }

    /**
     * Walk forms oldest-first and claim each completion for the form that
     * carries the blocks it produced — but only when exactly one form does.
     *
     * A duplicate copies `properties` verbatim, ids included, so one completion
     * can match an original and every copy of it. There is no fact in the data
     * that says which one the author was looking at, so nothing is written:
     * the page grades all of them `matched` at read time, which is true of each
     * and claims nothing that is not. Writing the oldest would have turned a
     * tie into a record that later readers could not tell from a real one.
     *
     * @param  array<string, list<int>>  $completionsByBlockId
     * @return array<int, int> completion id => form id
     */
    private function resolveOwningForms(array $completionsByBlockId): array
    {
        $owner = [];
        $ambiguous = [];

        Form::withTrashed()
            ->select(['id', 'properties'])
            ->orderBy('created_at')
            ->orderBy('id')
            ->chunk(self::CHUNK, function ($forms) use ($completionsByBlockId, &$owner, &$ambiguous) {
                foreach ($forms as $form) {
                    foreach (AiProvenance::blockIdsOfForm($form) as $blockId) {
                        foreach ($completionsByBlockId[$blockId] ?? [] as $completionId) {
                            $claimed = $owner[$completionId] ?? null;

                            if ($claimed === null) {
                                $owner[$completionId] = (int) $form->id;

                                continue;
                            }

                            if ($claimed !== (int) $form->id) {
                                $ambiguous[$completionId] = true;
                            }
                        }
                    }
                }
            });

        return array_diff_key($owner, $ambiguous);
    }

    /**
     * @param  array<int, int>  $formByCompletion
     */
    private function writeLinks(array $formByCompletion): void
    {
        $byForm = [];
        foreach ($formByCompletion as $completionId => $formId) {
            $byForm[$formId][] = $completionId;
        }

        $linked = 0;

        foreach ($byForm as $formId => $completionIds) {
            foreach (array_chunk($completionIds, self::CHUNK) as $chunk) {
                $linked += DB::table('ai_form_completions')
                    ->whereIn('id', $chunk)
                    ->whereNull('form_id')
                    ->update(['form_id' => $formId]);
            }
        }

        Log::info('Backfilled AI completion form links', [
            'linked' => $linked,
            'forms' => count($byForm),
        ]);
    }
};
