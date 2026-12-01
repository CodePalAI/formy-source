<?php

namespace App\Console\Commands\Studio;

use App\Console\Commands\Concerns\WakesStudioEngine;
use App\Models\Studio\StudioCheck;
use App\Models\Studio\StudioDocument;
use App\Models\Studio\StudioDocumentVersion;
use App\Models\Studio\StudioTemplate;
use App\Models\Studio\StudioWorkspaceAccess;
use App\Models\Workspace;
use App\Service\Audit\AuditLogger;
use App\Service\Studio\StudioAccess;
use App\Service\Studio\StudioAudit;
use App\Service\Studio\StudioChecks;
use App\Service\Studio\StudioInspector;
use App\Service\Studio\StudioTextAnalyzer;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * A fresh copy of a workspace's library, for a demo that starts clean:
 *
 *   php artisan studio:clone-library 404 512 --originals-only --dry-run
 *   php artisan studio:clone-library 404 512 --originals-only
 *   php artisan studio:clone-library 418 512 --templates=default
 *
 * Each document comes over with one version — its current one, or with
 * --originals-only the file as uploaded — pointing at the same stored files,
 * which are never written to again, with everything read from them (text,
 * thumbnail, health, language, folder): nothing is inspected again. The
 * templates come too: every one, only the source's default
 * (--templates=default, still the default), none (--templates=none) or
 * the ones named (--template=<id>, repeatable); checks people pinned only
 * with --with-checks; the studio profile (names in both languages, emblem,
 * examples) only with --with-profile. The target's studio stays as it was: copying a
 * library never opens it (no account gets the studio without an explicit
 * OK). --enable-access opens it too, audited as studio:access --enable is;
 * else open it with `php artisan studio:access {target} --enable --note=…`.
 * A target that already has documents is refused
 * unless --force, and then what it already has is skipped, so a second call
 * adds nothing. Ends with what differs between the two libraries.
 */
class StudioCloneLibraryCommand extends Command
{
    use WakesStudioEngine;

    protected $signature = 'studio:clone-library
                            {source : Workspace id to copy from}
                            {target : Workspace id to copy into}
                            {--originals-only : Each document as uploaded (its first version), not as runs left it}
                            {--with-checks : Also copy the checks people pinned}
                            {--with-profile : Also give the target the studio profile of the source (names in both languages, emblem, examples), audited}
                            {--templates=all : Which templates come: all, default (only the default template of the source) or none}
                            {--template=* : Only these templates of the source, by id (repeatable)}
                            {--force : Copy into a target that already has documents, skipping what it already has}
                            {--enable-access : Also open the studio for the target, audited (it stays as it was without this)}
                            {--dry-run : Say what would be copied, copy nothing}';

    protected $description = 'Copy a Document Studio library into another workspace, over the same files, without inspecting again.';

    public function handle(StudioInspector $inspector, StudioTextAnalyzer $analyzer, StudioAccess $access, StudioChecks $checks): int
    {
        if (! $this->wakeStudioEngine()) {
            return self::FAILURE;
        }

        $source = Workspace::find((int) $this->argument('source'));
        $target = Workspace::find((int) $this->argument('target'));
        if ($source === null || $target === null || $source->id === $target->id) {
            $this->error('Give two different existing workspaces: the library to copy, and where to copy it.');

            return self::FAILURE;
        }

        $existing = StudioDocument::forWorkspace($target)->count();
        if ($existing > 0 && ! $this->option('force')) {
            $this->error("Workspace {$target->id} already has {$existing} studio document(s); --force copies only what it does not have.");

            return self::FAILURE;
        }

        $originals = (bool) $this->option('originals-only');
        $documents = StudioDocument::forWorkspace($source)
            ->with(['versions' => fn ($query) => $query->orderBy('number')])
            ->orderBy('folder')
            ->orderBy('original_filename')
            ->get();

        $have = StudioDocument::forWorkspace($target)->with('currentVersion:id,sha256')->get()
            ->mapWithKeys(fn (StudioDocument $document) => [self::key($document->folder, $document->original_filename, (string) $document->currentVersion?->sha256) => true]);

        $plan = [];
        $unread = 0;
        foreach ($documents as $document) {
            $version = $originals ? $document->versions->first() : $document->versions->firstWhere('id', $document->current_version_id);
            if ($version === null || ! is_array($version->meta)) {
                $unread++;

                continue;
            }
            if (! isset($have[self::key($document->folder, $document->original_filename, $version->sha256)])) {
                $plan[] = [$document, $version];
            }
        }

        $templates = $this->templates($source);
        if ($templates === null) {
            return self::FAILURE;
        }
        $templates = $templates->reject(fn (StudioTemplate $template) => StudioTemplate::query()->where('workspace_id', $target->id)->where('name', $template->name)->exists());
        $pinned = $this->option('with-checks')
            ? StudioCheck::forWorkspace($source->id)->where('is_default', false)->get()
                ->reject(fn (StudioCheck $check) => StudioCheck::query()->where('workspace_id', $target->id)->where('signature', $check->signature)->exists())
            : collect();

        $this->info(sprintf(
            '%s %d document(s) (%s), %d template(s), %d pinned check(s) from workspace %d to %d; %d already there, %d not read yet and left out.',
            $this->option('dry-run') ? 'Would copy' : 'Copying',
            count($plan),
            $originals ? 'as uploaded' : 'as they are now',
            $templates->count(),
            $pinned->count(),
            $source->id,
            $target->id,
            $documents->count() - count($plan) - $unread,
            $unread,
        ));

        if ($this->option('dry-run')) {
            $this->line($this->option('enable-access')
                ? "Would open the studio for workspace {$target->id}, audited."
                : "Would leave the studio for workspace {$target->id} as it is.");
            $this->where($target);

            return self::SUCCESS;
        }

        DB::transaction(function () use ($plan, $target, $inspector, $analyzer, $templates, $pinned) {
            $copies = [];
            foreach ($plan as [$document, $version]) {
                $copy = StudioDocument::query()->create([
                    'workspace_id' => $target->id,
                    'folder' => $document->folder,
                    'title' => $document->title,
                    'original_filename' => $document->original_filename,
                    'format' => $version->format,
                    'inspection_status' => StudioDocument::INSPECTION_READY,
                ]);
                $copied = StudioDocumentVersion::query()->create([
                    'document_id' => $copy->id,
                    'number' => 1,
                    'storage_path' => $version->storage_path,
                    'sha256' => $version->sha256,
                    'size' => $version->size,
                    'format' => $version->format,
                    'page_count' => $version->page_count,
                    'thumbnail_path' => $version->thumbnail_path,
                    'text_excerpt' => $version->text_excerpt,
                    'meta' => $version->meta,
                    'created_at' => now(),
                ]);
                $copy->forceFill(['current_version_id' => $copied->id])->save();
                $inspector->syncDocument($copy, $copied);
                $copy->forceFill(['title' => $document->title, 'language' => $analyzer->language((string) $copied->text_excerpt) ?? $copy->language])->save();
                $copies[$document->id] = $copy;
            }

            foreach ($plan as [$document]) {
                if ($document->paired_document_id !== null && isset($copies[$document->paired_document_id])) {
                    $copies[$document->id]->forceFill(['paired_document_id' => $copies[$document->paired_document_id]->id])->save();
                }
            }

            // Each template whole (a Word template's kind, reading and region with it), as the enterprise copy makes it.
            foreach ($templates as $template) {
                app(\App\Service\Studio\StudioOrgSetup::class)->replicate($template, $target);
            }
            foreach ($pinned as $check) {
                StudioCheck::query()->create(['workspace_id' => $target->id] + $check->only(['slug', 'kind', 'params', 'query', 'signature', 'label_he', 'description_he', 'is_default', 'severity', 'position']));
            }
        });

        if ($this->option('with-profile')) {
            // The source's profile, whole, audited in the target's studio log (as the enterprise setup applies it).
            app(\App\Service\Studio\StudioOrgSetup::class)->applyProfile($source, [$target], null);
        }
        if ($this->option('enable-access')) {
            // Opened as studio:access --enable opens it, and audited the same way.
            $note = "studio:clone-library from workspace {$source->id}";
            $access->enable($target, null, $note);
            AuditLogger::record('workspace.studio_access_enabled', [
                'actor' => null,
                'workspace_id' => $target->id,
                'target' => $target,
                'summary' => 'Document Studio opened (console)',
                'meta' => ['note' => $note],
            ]);
            $this->info("Opened the studio for workspace {$target->id}.");
        } elseif (StudioWorkspaceAccess::query()->find($target->id) === null) {
            $this->line("The studio stays closed for workspace {$target->id}. To open it, with an explicit OK: php artisan studio:access {$target->id} --enable --note=\"…\"");
        }
        StudioAudit::record(StudioAudit::LIBRARY_CLONED, $target->id, null, null, [
            'source_workspace_id' => $source->id,
            'documents' => count($plan),
            'templates' => $templates->count(),
            'pinned_checks' => $pinned->count(),
            'originals_only' => $originals,
        ]);

        $this->parity($source, $target, $checks);
        $this->where($target);

        return self::SUCCESS;
    }

    /**
     * The source's templates that are to come, as --templates and
     * --template say; null, said, for options that cannot be met.
     *
     * @return \Illuminate\Support\Collection<int, StudioTemplate>|null
     */
    private function templates(Workspace $source): ?\Illuminate\Support\Collection
    {
        $which = (string) $this->option('templates');
        $ids = array_values(array_unique(array_filter(array_map('strval', (array) $this->option('template')), static fn (string $id) => $id !== '')));
        if (! in_array($which, ['all', 'default', 'none'], true)) {
            $this->error("--templates is one of all, default or none, not \"{$which}\".");

            return null;
        }
        if ($ids !== [] && $which !== 'all') {
            $this->error('Choose one of --templates and --template.');

            return null;
        }

        $query = StudioTemplate::query()->where('workspace_id', $source->id);
        if ($ids !== []) {
            $found = (clone $query)->whereIn('id', $ids)->pluck('id')->map(static fn ($id) => (string) $id)->all();
            $missing = array_values(array_diff($ids, $found));
            if ($missing !== []) {
                $this->error("Workspace {$source->id} has no template " . implode(', ', $missing) . '.');

                return null;
            }

            return $query->whereIn('id', $ids)->get();
        }

        return match ($which) {
            'none' => collect(),
            'default' => tap($query->where('is_default', true)->get(), function ($templates) use ($source) {
                if ($templates->isEmpty()) {
                    $this->warn("Workspace {$source->id} has no default template: no template is copied.");
                }
            }),
            default => $query->get(),
        };
    }

    /** The target and the link that opens its studio, switching to it. */
    private function where(Workspace $target): void
    {
        $front = rtrim((string) config('app.front_url'), '/');
        $this->info("Workspace {$target->id} ({$target->name}): {$front}/studio?workspace_id={$target->id}");
    }

    /** What differs between the two libraries now: counts, folders, languages, checks. */
    private function parity(Workspace $source, Workspace $target, StudioChecks $checks): void
    {
        $measure = function (Workspace $workspace) use ($checks): array {
            $documents = StudioDocument::forWorkspace($workspace)->get(['folder', 'language']);
            $byFolder = $documents->countBy(fn (StudioDocument $document) => (string) $document->folder)->sortKeys()->all();
            $byLanguage = $documents->countBy(fn (StudioDocument $document) => (string) $document->language)->sortKeys()->all();
            $counts = collect($checks->list($workspace->id)['checks'])->mapWithKeys(fn (array $entry) => [$entry['check']->label_he => $entry['count']])->all();

            return ['documents' => ['' => $documents->count()], 'folder' => $byFolder, 'language' => $byLanguage, 'check' => $counts];
        };

        $from = $measure($source);
        $to = $measure($target);
        $rows = [];
        foreach ($from as $kind => $values) {
            foreach (array_unique([...array_keys($values), ...array_keys($to[$kind])]) as $name) {
                $a = $values[$name] ?? 0;
                $b = $to[$kind][$name] ?? 0;
                if ($a !== $b) {
                    $rows[] = [$kind, $name === '' ? '—' : $name, $a, $b];
                }
            }
        }

        if ($rows === []) {
            $this->info("Parity: workspace {$target->id} matches {$source->id} in documents, folders, languages and checks.");

            return;
        }

        $this->warn('Differences (a run that changed documents in the source shows here when copying originals):');
        $this->table(['What', 'Name', "Workspace {$source->id}", "Workspace {$target->id}"], $rows);
    }

    private static function key(?string $folder, string $filename, string $sha256): string
    {
        return ($folder ?? '') . '|' . $filename . '|' . $sha256;
    }
}
