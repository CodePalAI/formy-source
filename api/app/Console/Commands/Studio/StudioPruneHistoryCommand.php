<?php

namespace App\Console\Commands\Studio;

use App\Models\Studio\StudioChatMessage;
use App\Models\Studio\StudioConversation;
use App\Models\Studio\StudioRun;
use App\Models\Workspace;
use App\Service\Studio\StudioAudit;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;

/**
 * Hides rehearsal history from what a person sees ("בקשות קודמות", the chat
 * history) before a demo, without deleting anything:
 *
 *   php artisan studio:prune-history 404 --before="2026-10-18 20:00" --keep=<run id> --dry-run
 *   php artisan studio:prune-history 404 --restore
 *
 * Runs and conversations get `hidden_at`; documents, versions and run items
 * are never touched, and a hidden run can still be opened, reviewed and
 * rolled back by its id. A run that changed documents is hidden only with
 * --include-applied, and one still working never. A conversation is hidden
 * with it when every run it planned is hidden. Checks, templates, documents
 * and forms made from templates are never touched (no list shows earlier
 * generated forms). One audit entry says what.
 */
class StudioPruneHistoryCommand extends Command
{
    protected $signature = 'studio:prune-history
                            {workspace : Workspace id}
                            {--before= : Only what was created before this time (default: now)}
                            {--keep=* : Run ids to keep visible, with their conversations}
                            {--include-applied : Also hide runs that changed documents (their versions stay)}
                            {--restore : Show everything hidden again}
                            {--dry-run : Say what would change, change nothing}';

    protected $description = 'Hide Document Studio rehearsal runs and conversations from the lists before a demo; nothing is deleted.';

    private const ACTIVE = [StudioRun::STATUS_PLANNING, StudioRun::STATUS_PREVIEWING, StudioRun::STATUS_RUNNING];

    public function handle(): int
    {
        $workspace = Workspace::find((int) $this->argument('workspace'));
        if ($workspace === null) {
            $this->error('No workspace with id ' . $this->argument('workspace') . '.');

            return self::FAILURE;
        }

        $dryRun = (bool) $this->option('dry-run');

        if ($this->option('restore')) {
            $runs = StudioRun::forWorkspace($workspace)->whereNotNull('hidden_at');
            $conversations = StudioConversation::forWorkspace($workspace)->whereNotNull('hidden_at');
            $this->info(sprintf('%s %d run(s) and %d conversation(s).', $dryRun ? 'Would show again' : 'Showing again', (clone $runs)->count(), (clone $conversations)->count()));
            if (! $dryRun) {
                $runs->update(['hidden_at' => null]);
                $conversations->update(['hidden_at' => null]);
            }

            return self::SUCCESS;
        }

        $before = $this->option('before') ? Carbon::parse((string) $this->option('before')) : now();

        // A whole id, or any part of one that names a single run (the table
        // prints the last twelve characters, which tell runs apart).
        $ids = StudioRun::forWorkspace($workspace)->pluck('id')->map(fn ($id) => (string) $id);
        $keep = [];
        foreach (array_filter((array) $this->option('keep'), 'is_string') as $part) {
            $part = strtolower(trim($part));
            $matches = $part === '' ? collect() : $ids->filter(fn (string $id) => str_contains($id, $part))->values();
            if ($matches->count() !== 1) {
                $this->error("--keep={$part} matches " . $matches->count() . ' runs of this workspace; give more of the id.');

                return self::FAILURE;
            }
            $keep[] = $matches->first();
        }

        $candidates = StudioRun::forWorkspace($workspace)
            ->whereNull('hidden_at')
            ->where('created_at', '<', $before)
            ->whereNotIn('id', $keep)
            ->whereNotIn('status', self::ACTIVE)
            ->withExists(['items as applied' => fn ($item) => $item->where('is_preview', false)->whereNotNull('result_version_id')])
            ->orderBy('created_at')
            ->get(['id', 'status', 'instruction', 'created_at']);

        $hidden = $candidates->filter(fn (StudioRun $run) => ! $run->applied || $this->option('include-applied'));
        $leftApplied = $candidates->count() - $hidden->count();

        // A conversation goes when nothing it planned stays in sight.
        $visibleRuns = StudioRun::forWorkspace($workspace)->whereNull('hidden_at')->whereNotIn('id', $hidden->modelKeys())->pluck('id')->all();
        $conversations = StudioConversation::forWorkspace($workspace)
            ->whereNull('hidden_at')
            ->where('created_at', '<', $before)
            ->whereNotIn('id', StudioChatMessage::query()->whereIn('run_id', $visibleRuns)->select('conversation_id'))
            ->orderBy('created_at')
            ->get(['id', 'title_he', 'created_at']);

        $this->table(['Run', 'Status', 'Created', 'Request'], $hidden->map(fn (StudioRun $run) => [
            substr((string) $run->id, -12),
            $run->status . ($run->applied ? ' (applied)' : ''),
            optional($run->created_at)->format('Y-m-d H:i'),
            mb_substr((string) $run->instruction, 0, 60),
        ])->all());
        $this->table(['Conversation', 'Created', 'Title'], $conversations->map(fn (StudioConversation $conversation) => [
            substr((string) $conversation->id, -12),
            optional($conversation->created_at)->format('Y-m-d H:i'),
            mb_substr((string) $conversation->title_he, 0, 60),
        ])->all());
        $this->info(sprintf(
            '%s %d run(s) and %d conversation(s)%s.',
            $dryRun ? 'Would hide' : 'Hid',
            $hidden->count(),
            $conversations->count(),
            $leftApplied > 0 ? "; {$leftApplied} run(s) that changed documents stay (--include-applied hides them)" : '',
        ));

        if (! $dryRun && ($hidden->isNotEmpty() || $conversations->isNotEmpty())) {
            $at = now();
            StudioRun::query()->whereIn('id', $hidden->modelKeys())->update(['hidden_at' => $at]);
            StudioConversation::query()->whereIn('id', $conversations->modelKeys())->update(['hidden_at' => $at]);
            StudioAudit::record(StudioAudit::HISTORY_HIDDEN, $workspace->id, null, null, [
                'before' => $before->toIso8601String(),
                'kept' => $keep,
                'include_applied' => (bool) $this->option('include-applied'),
                'runs' => array_slice($hidden->modelKeys(), 0, 200),
                'run_count' => $hidden->count(),
                'conversation_count' => $conversations->count(),
            ]);
        }

        return self::SUCCESS;
    }
}
