<?php

namespace App\Console\Commands\Email;

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationStep;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\File;

/**
 * Write automations out as reviewable files.
 *
 * The counterpart of `email:automations:import`, and the round trip both halves
 * are for: an automation edited in the admin panel is invisible to code review
 * until somebody exports it. Running this after a change turns "I adjusted the
 * dunning sequence" into a diff.
 */
class ExportEmailAutomations extends Command
{
    protected $signature = 'email:automations:export
        {--path=database/email-automations : Directory to write into, relative to the api root}
        {--key=* : Export only these automation keys}
        {--stdout : Print one JSON document instead of writing files}';

    protected $description = 'Export email automations to JSON for review in version control';

    public function handle(): int
    {
        $query = EmailAutomation::query()->with(['steps' => fn ($q) => $q->orderBy('position')])->orderBy('key');

        if ($keys = array_filter((array) $this->option('key'))) {
            $query->whereIn('key', $keys);
        }

        $automations = $query->get();

        if ($automations->isEmpty()) {
            $this->warn('No automations matched.');

            return self::SUCCESS;
        }

        $documents = $automations->map(fn (EmailAutomation $automation) => $this->document($automation));

        if ($this->option('stdout')) {
            $this->line(json_encode(
                $documents->values(),
                JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES,
            ));

            return self::SUCCESS;
        }

        $directory = base_path((string) $this->option('path'));
        File::ensureDirectoryExists($directory);

        foreach ($documents as $document) {
            File::put(
                $directory.'/'.$document['key'].'.json',
                json_encode($document, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)."\n",
            );

            $this->line('  '.$document['key'].': '.count($document['steps']).' step(s)');
        }

        $this->info($documents->count().' automation(s) written to '.$directory);

        return self::SUCCESS;
    }

    /**
     * The automation as data, without anything that belongs to this environment.
     *
     * `status` is written because it is genuinely part of the journey's
     * definition — shipping a file that says `shadow` documents the intent —
     * but the importer only applies it to automations it is creating, so
     * exporting from production cannot reactivate something staging paused.
     */
    private function document(EmailAutomation $automation): array
    {
        return [
            'key' => $automation->key,
            'name' => $automation->name,
            'description' => $automation->description,
            'trigger_event' => $automation->trigger_event,
            'trigger_filters' => $automation->trigger_filters ?: null,
            'recovery_purpose' => $automation->recovery_purpose ?: null,
            'exit_events' => $automation->exit_events ?: null,
            'goal_event' => $automation->goal_event,
            'goal_window_hours' => $automation->goal_window_hours,
            'reentry_policy' => $automation->reentry_policy,
            'quiet_hours' => $automation->quiet_hours,
            'status' => $automation->status,
            'steps' => $automation->steps
                ->map(fn (EmailAutomationStep $step) => array_filter([
                    'position' => $step->position,
                    'type' => $step->type,
                    'template_key' => $step->template_key,
                    'wait_minutes' => $step->wait_minutes,
                    'conditions' => $step->conditions ?: null,
                ], fn ($value) => $value !== null))
                ->values()
                ->all(),
        ];
    }
}
