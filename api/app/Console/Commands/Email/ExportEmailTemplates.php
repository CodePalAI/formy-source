<?php

namespace App\Console\Commands\Email;

use App\Models\Email\EmailTemplate;
use App\Service\Email\EmailTemplateValidator;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\File;

/**
 * Write email templates out as reviewable files.
 *
 * The counterpart of `email:templates:import`, and the reason both exist: an
 * agent editing copy through the admin API leaves no trace anyone can review,
 * while a JSON file in the repo goes through a pull request like every other
 * change. Export, edit, import is the loop that makes template edits auditable
 * without taking the live editor away from the people who prefer it.
 */
class ExportEmailTemplates extends Command
{
    protected $signature = 'email:templates:export
        {--path=database/email-templates : Directory to write into, relative to the api root}
        {--key=* : Export only these template keys}
        {--stdout : Print one JSON document instead of writing files}';

    protected $description = 'Export email templates to JSON for review in version control';

    public function handle(EmailTemplateValidator $validator): int
    {
        $query = EmailTemplate::query()->orderBy('key');

        if ($keys = array_filter((array) $this->option('key'))) {
            $query->whereIn('key', $keys);
        }

        $templates = $query->get();

        if ($templates->isEmpty()) {
            $this->warn('No templates matched.');

            return self::SUCCESS;
        }

        $documents = $templates->map(fn (EmailTemplate $template) => $this->document($template, $validator));

        if ($this->option('stdout')) {
            $this->line(json_encode($documents->values(), JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));

            return self::SUCCESS;
        }

        $directory = base_path((string) $this->option('path'));
        File::ensureDirectoryExists($directory);

        foreach ($documents as $document) {
            $file = $directory.'/'.$document['key'].'.json';

            File::put($file, json_encode(
                $document,
                JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES,
            )."\n");

            $this->line('  '.$document['key']);
        }

        $this->info($documents->count().' template(s) written to '.$directory);

        return self::SUCCESS;
    }

    /**
     * The template as data, without anything that belongs to this environment.
     *
     * Ids, uuids, timestamps and author columns are omitted on purpose: they
     * differ per environment, and including them would make every export from
     * staging show up as a diff against every export from production.
     */
    private function document(EmailTemplate $template, EmailTemplateValidator $validator): array
    {
        return [
            'key' => $template->key,
            'name' => $template->name,
            'description' => $template->description,
            'category' => $template->category,
            'advertising_label_enabled' => $template->advertising_label_enabled,
            'trigger_key' => $template->trigger_key,
            'body_format' => $template->body_format,
            'default_locale' => $template->default_locale,
            'from_name' => $template->from_name,
            'from_email' => $template->from_email,
            'reply_to' => $template->reply_to,
            'is_system' => (bool) $template->is_system,
            'content' => $template->content,
            // Recorded rather than trusted: an import re-validates from scratch,
            // but a reviewer reading the diff should be able to see that the
            // file was valid when it was written.
            'validation_errors' => $validator->validate($template) ?: null,
        ];
    }
}
