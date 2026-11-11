<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Models\Forms\FormVersion;
use App\Models\User;
use App\Models\Workspace;
use App\Exceptions\FormRevisionException;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Formy — put a whole bulk run back the way it was.
 *
 * A bulk find & replace snapshots each form before it writes to it, and tags
 * every one of those snapshots with the run that made it. Reversing the run is
 * therefore not a guess or a re-run of the change backwards: it is restoring a
 * known set of exact prior states.
 *
 * Doing it backwards would be the obvious alternative and is wrong. Replacing
 * "הביטוח הלאומי" back to "המוסד לביטוח לאומי" would also hit the places the
 * original text legitimately already read that way, so a reverse replace
 * silently edits forms the first run never touched.
 *
 * Applied at most once per run. Each restored snapshot is deleted as it is
 * used, so a second reverse cannot roll a form back over edits made after the
 * first one — the case that turns a safety net into data loss.
 */
class BulkFormReverter
{
    /** Forms per chunk, matching the jobs whose work this undoes. */
    private const CHUNK = 50;

    /**
     * How many forms a run still has snapshots for.
     *
     * Reported before the user commits, because it is not always the number
     * they expect: retention is twenty versions per form, so a form edited
     * twenty times since the run no longer holds the state being restored.
     */
    public function pending(Workspace $workspace, string $batchId): int
    {
        return $this->query($workspace, $batchId)->count();
    }

    public function preview(Workspace $workspace, string $batchId, User $actor): array
    {
        $versions = $this->query($workspace, $batchId)->with('form')->get();
        abort_if($versions->count() > FormRevision::MAX_SELECTION, 422, trans('messages.form.bulk_revision_scope_too_large'));
        $expected = [];
        $conflicts = 0;
        foreach ($versions as $version) {
            if ($version->form === null) {
                continue;
            }
            Gate::forUser($actor)->authorize('update', $version->form);
            $expected[$version->form_id] = $version->form->definition_revision;
            if ($version->definition_revision === null || $version->form->definition_revision !== $version->definition_revision + 1) {
                $conflicts++;
            }
        }

        return ['forms' => count($expected), 'conflicts' => $conflicts, 'expected_revisions' => (object) $expected];
    }

    /**
     * @return array{restored:int, missing:int, failed:array<int, array{id:mixed, title:?string, reason:string}>}
     */
    public function revert(
        Workspace $workspace,
        string $batchId,
        User $user,
        array $expectedRevisions,
        ?callable $onProgress = null
    ): array {
        $restored = 0;
        $failed = [];
        $processed = 0;
        $total = count($expectedRevisions);

        $this->query($workspace, $batchId)
            ->whereIn('form_id', array_keys($expectedRevisions))
            ->with('form')
            ->chunkById(self::CHUNK, function ($versions) use (
                $user,
                $expectedRevisions,
                $onProgress,
                $total,
                &$restored,
                &$failed,
                &$processed
            ) {
                foreach ($versions as $version) {
                    $processed++;
                    $form = $version->form;

                    if ($form === null) {
                        continue;
                    }

                    try {
                        if (Gate::forUser($user)->denies('update', $form)) {
                            $failed[] = $this->failure($form, 'forbidden');

                            continue;
                        }

                        app(FormDefinitionOperations::class)->restoreBatch($user, $form, $expectedRevisions[$form->id], $version);
                        $restored++;
                    } catch (FormRevisionException $exception) {
                        $failed[] = $this->failure($form, $exception->errorCode);
                    } catch (Throwable $exception) {
                        Log::warning('Reverting one form in a bulk run failed', [
                            'form_id' => $form->id,
                            'batch_id' => $version->batch_id,
                            'error' => $exception->getMessage(),
                        ]);

                        $failed[] = $this->failure($form, 'error');
                    }
                }

                if ($onProgress !== null) {
                    $onProgress($processed, $total);
                }
            });

        if ($onProgress !== null) {
            $onProgress($total, $total);
        }

        return [
            'restored' => $restored,
            // Forms the run changed whose snapshot has since been pushed out of
            // history. Counted rather than hidden: "580 of 600 restored" is a
            // fact the user has to be told, not rounded away.
            'missing' => max(0, $total - $restored - count($failed)),
            'failed' => $failed,
        ];
    }

    private function query(Workspace $workspace, string $batchId)
    {
        return FormVersion::query()
            ->where('batch_id', $batchId)
            ->whereIn('form_id', $workspace->forms()->getQuery()->select('id'));
    }

    private function failure(Form $form, string $reason): array
    {
        return [
            'id' => $form->id,
            'title' => $form->title,
            'reason' => $reason,
        ];
    }
}
