<?php

namespace App\Console\Commands\Email;

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationStep;
use App\Models\Email\EmailTemplate;
use App\Service\Email\EmailConditionRegistry;
use App\Service\Email\EmailTriggerRegistry;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Throwable;

/**
 * Imports automations from version-controlled JSON.
 *
 * The journeys that replaced the Make.com scenarios live in
 * `database/email-automations/` so a change to one is a reviewable diff rather
 * than a click in somebody's browser that nobody else can see.
 *
 * Imports arrive as **shadow** by default. A journey that starts sending the
 * moment it is deployed has never been tested against real traffic; one that
 * enrols and records for a week can be diffed against what actually went out
 * before it is trusted with an inbox.
 */
class ImportEmailAutomations extends Command
{
    protected $signature = 'email:automations:import
        {--path=database/email-automations : Directory or single .json file, relative to the api root}
        {--dry-run : Report what would change without writing}
        {--activate : Import as active rather than shadow}
        {--missing-only : Leave existing journeys, including deleted ones, unchanged}
        {--force : Overwrite journeys an admin has edited, discarding those edits}';

    protected $description = 'Import email automations from JSON';

    /** @var array<int, string> */
    private array $skipped = [];

    public function handle(): int
    {
        $this->skipped = [];
        $documents = $this->read();

        if ($documents === null) {
            return self::FAILURE;
        }

        if ($documents === []) {
            $this->warn('Nothing to import.');

            return self::SUCCESS;
        }

        $dryRun = (bool) $this->option('dry-run');
        $failed = 0;
        $existingSkipped = 0;

        foreach ($documents as $source => $document) {
            try {
                if ($this->option('missing-only')
                    && is_string($document['key'] ?? null)
                    && EmailAutomation::withTrashed()->where('key', $document['key'])->exists()) {
                    $this->line('  '.$document['key'].': skipped (already exists)');
                    $existingSkipped++;

                    continue;
                }

                $this->apply($document, $dryRun);
            } catch (Throwable $e) {
                $this->error('  '.$source.': '.$e->getMessage());
                $failed++;
            }
        }

        if ($this->skipped !== []) {
            $this->newLine();
            $this->warn(count($this->skipped).' journey(s) were left alone because an admin has edited them:');

            foreach ($this->skipped as $key) {
                $this->line('  - '.$key);
            }

            $this->line('Run with --force to overwrite them, or use "Restore shipped version" on the journey screen.');
        }

        if ($failed > 0) {
            $this->error($failed.' automation(s) could not be imported.');

            return self::FAILURE;
        }

        $this->info(
            (count($documents) - count($this->skipped) - $existingSkipped).' automation(s) '
            .($dryRun ? 'checked' : 'imported').'.'
        );

        return self::SUCCESS;
    }

    /**
     * @return array<string, array>|null
     */
    private function read(): ?array
    {
        $path = base_path((string) $this->option('path'));

        if (! File::exists($path)) {
            $this->error('Path does not exist: '.$path);

            return null;
        }

        $files = File::isDirectory($path)
            ? collect(File::files($path))
                ->filter(fn ($f) => $f->getExtension() === 'json')
                ->map->getPathname()
                ->values()
                ->all()
            : [$path];

        $documents = [];

        foreach ($files as $file) {
            $decoded = json_decode((string) File::get($file), true);

            if (! is_array($decoded)) {
                $this->error('  '.basename($file).': not valid JSON');

                return null;
            }

            $documents[basename($file)] = $decoded;
        }

        return $documents;
    }

    private function apply(array $document, bool $dryRun): void
    {
        $key = $document['key'] ?? null;

        if (! is_string($key) || $key === '') {
            throw new \RuntimeException('missing "key"');
        }

        $this->validate($document);

        DB::transaction(function () use ($document, $key, $dryRun) {
            // Trashed rows are included deliberately. `key` is unique at the
            // database level and soft deletes leave the row in place, so
            // looking only at live automations means re-importing one somebody
            // deleted dies on the unique index instead of bringing it back.
            $automation = EmailAutomation::withTrashed()->lockForUpdate()->firstOrNew(['key' => $key]);

            if ($automation->isCustomized() && ! $this->option('force')) {
                $this->skipped[] = $key;
                $this->line('  '.$key.': skipped (edited in the admin panel)');

                return;
            }

            if ($dryRun) {
                if ($automation->exists) {
                    $automation->replaceSteps($document['steps'], true);
                }
                $this->line('  '.$key.': '.($automation->exists ? 'would update' : 'would create'));

                return;
            }

            $wasTrashed = $automation->trashed();

            if ($wasTrashed) {
                $automation->restore();
            }

            $automation->fill([
                'name' => $document['name'] ?? $key,
                'description' => $document['description'] ?? null,
                'trigger_event' => $document['trigger_event'],
                'trigger_filters' => $document['trigger_filters'] ?? null,
                'recovery_purpose' => $document['recovery_purpose'] ?? null,
                'exit_events' => $document['exit_events'] ?? null,
                'goal_event' => $document['goal_event'] ?? null,
                'goal_window_hours' => $document['goal_window_hours'] ?? null,
                'reentry_policy' => $document['reentry_policy'] ?? EmailAutomation::REENTRY_ONCE,
                'quiet_hours' => $document['quiet_hours'] ?? null,
            ]);

            // An existing automation keeps whatever status the admin put it in.
            // Re-importing must never silently reactivate a journey somebody
            // paused, nor demote one they promoted to active.
            //
            // A restored one is the exception: it was deleted, the world moved
            // on while it was gone, and bringing it straight back as `active`
            // would start sending on the strength of a decision nobody has
            // revisited. It comes back in shadow like anything else new.
            //
            // A file may ask for `paused`, and that is the one status a new
            // journey is allowed to declare for itself. Shadow is not a
            // substitute: shadow journeys open runs, evaluate steps and record
            // simulated sends, which is exactly the machinery a feature shipped
            // dormant behind a cutover has no business starting. `--activate`
            // does not override it, or the request would be meaningless.
            if (! $automation->exists || $wasTrashed) {
                $automation->status = match (true) {
                    ($document['status'] ?? null) === EmailAutomation::STATUS_PAUSED => EmailAutomation::STATUS_PAUSED,
                    (bool) $this->option('activate') => EmailAutomation::STATUS_ACTIVE,
                    default => EmailAutomation::STATUS_SHADOW,
                };
            }

            $automation->is_system = true;

            // The file has just become the truth for this row again, whether we
            // got here on a fresh import or by forcing over an edit.
            $automation->customized_at = null;
            $automation->customized_by = null;
            $automation->save();

            $automation->replaceSteps($document['steps']);

            $this->line('  '.$key.': '.$automation->status.', '.$automation->steps()->count().' step(s)');
        });
    }

    /**
     * Catch the mistakes that would otherwise surface as a journey that
     * silently never sends.
     */
    private function validate(array $document): void
    {
        $trigger = $document['trigger_event'] ?? null;

        if (! EmailTriggerRegistry::exists($trigger)) {
            throw new \RuntimeException('unknown trigger "'.$trigger.'"');
        }

        foreach ($document['exit_events'] ?? [] as $exit) {
            if (! EmailTriggerRegistry::exists($exit)) {
                throw new \RuntimeException('unknown exit event "'.$exit.'"');
            }
        }

        $goal = $document['goal_event'] ?? null;

        if ($goal !== null && ! EmailTriggerRegistry::exists($goal)) {
            throw new \RuntimeException('unknown goal event "'.$goal.'"');
        }

        $steps = $document['steps'] ?? [];

        if ($steps === []) {
            throw new \RuntimeException('has no steps');
        }

        $positions = [];

        foreach ($steps as $step) {
            $position = $step['position'] ?? null;

            if (! is_int($position)) {
                throw new \RuntimeException('a step is missing "position"');
            }

            if (in_array($position, $positions, true)) {
                throw new \RuntimeException('duplicate step position '.$position);
            }

            $positions[] = $position;

            if (! in_array($step['type'] ?? null, EmailAutomationStep::TYPES, true)) {
                throw new \RuntimeException('step '.$position.' has an unknown type');
            }

            if ($step['type'] === EmailAutomationStep::TYPE_SEND) {
                $templateKey = $step['template_key'] ?? null;

                if (! is_string($templateKey) || $templateKey === '') {
                    throw new \RuntimeException('step '.$position.' sends nothing');
                }

                // Checked against the database rather than the shipped files:
                // an automation referring to a template that was never imported
                // is the failure mode this is here to catch.
                if (! EmailTemplate::query()->where('key', $templateKey)->exists()) {
                    throw new \RuntimeException('step '.$position.' references missing template "'.$templateKey.'"');
                }
            }

            if ($step['type'] === EmailAutomationStep::TYPE_WAIT && ! is_int($step['wait_minutes'] ?? null)) {
                throw new \RuntimeException('step '.$position.' waits for an unspecified time');
            }

            foreach ($step['conditions'] ?? [] as $condition) {
                if (! EmailConditionRegistry::exists($condition)) {
                    throw new \RuntimeException('step '.$position.' uses unknown condition "'.$condition.'"');
                }
            }
        }
    }
}
