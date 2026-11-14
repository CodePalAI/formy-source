<?php

namespace App\Console\Commands\Email;

use App\Models\Email\EmailTemplate;
use App\Service\Email\EmailTemplateValidator;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Validator;
use Throwable;

/**
 * Load email templates from reviewed JSON files.
 *
 * Deliberately conservative about status. An import never activates anything
 * that was not already active, and never silently keeps a template live that
 * the imported content has broken. A deploy that turned on an email nobody
 * approved, or kept sending one that no longer renders, would be a worse
 * failure than a template sitting in draft until someone looks at it.
 *
 * `--dry-run` exists because this is the command an agent runs. Being able to
 * see what would change, with validation, before anything is written is what
 * makes it safe to hand to one.
 */
class ImportEmailTemplates extends Command
{
    protected $signature = 'email:templates:import
        {--path=database/email-templates : Directory or single .json file, relative to the api root}
        {--dry-run : Report what would change without writing}
        {--missing-only : Leave existing templates, including deleted ones, unchanged}
        {--activate : Activate imported templates that validate cleanly}';

    protected $description = 'Import email templates from JSON';

    public function handle(EmailTemplateValidator $validator): int
    {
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
        $skipped = 0;

        foreach ($documents as $source => $document) {
            try {
                if (! $this->apply($document, $validator, $dryRun)) {
                    $skipped++;
                }
            } catch (Throwable $e) {
                $this->error('  '.$source.': '.$e->getMessage());
                $failed++;
            }
        }

        if ($failed > 0) {
            $this->error($failed.' template(s) could not be imported.');

            return self::FAILURE;
        }

        $this->info((count($documents) - $skipped).' template(s) '.($dryRun ? 'checked' : 'imported').'.');

        return self::SUCCESS;
    }

    /**
     * @return array<string, array>|null  Null on a read error the run cannot continue past.
     */
    private function read(): ?array
    {
        $path = base_path((string) $this->option('path'));

        $files = File::isDirectory($path)
            ? collect(File::files($path))->filter(fn ($f) => $f->getExtension() === 'json')->map->getPathname()->values()->all()
            : [$path];

        $documents = [];

        foreach ($files as $file) {
            if (! File::exists($file)) {
                $this->error('Not found: '.$file);

                return null;
            }

            $decoded = json_decode(File::get($file), true);

            if (! is_array($decoded)) {
                $this->error('Not valid JSON: '.$file);

                return null;
            }

            // A file may hold one template or a list of them, because the
            // export writes both shapes depending on --stdout.
            $list = array_is_list($decoded) ? $decoded : [$decoded];

            foreach ($list as $index => $document) {
                $documents[basename($file).'#'.$index] = $document;
            }
        }

        return $documents;
    }

    private function apply(array $document, EmailTemplateValidator $validator, bool $dryRun): bool
    {
        $key = $document['key'] ?? null;

        if (! is_string($key) || $key === '') {
            throw new \RuntimeException('missing "key"');
        }

        return DB::transaction(function () use ($document, $key, $validator, $dryRun) {
            $existing = EmailTemplate::withTrashed()->where('key', $key)->lockForUpdate()->first();

            if ($this->option('missing-only') && $existing !== null) {
                $this->line('  '.$key.': skipped (already exists)');

                return false;
            }

            if (! is_array($document['content'] ?? null)) {
                throw new \RuntimeException('missing "content"');
            }

            Validator::make($document, [
                'advertising_label_enabled' => 'sometimes|boolean',
            ])->validate();

            // Keep the locked, persisted state intact until it is snapshotted.
            $template = $existing !== null ? clone $existing : new EmailTemplate(['key' => $key]);
            $template->fill(collect($document)->only([
                'name', 'description', 'category', 'trigger_key',
                'advertising_label_enabled',
                'body_format', 'content', 'default_locale',
                'from_name', 'from_email', 'reply_to',
            ])->all());

            $template->body_format ??= EmailTemplate::FORMAT_BLOCKS;
            $template->default_locale ??= config('app.locale', 'he');
            $template->is_system = (bool) ($document['is_system'] ?? $template->is_system ?? false);

            $errors = $validator->validate($template);
            $status = $this->resolveStatus($existing, $errors);

            $label = $existing ? ($existing->trashed() ? 'restore' : 'update') : 'create';
            $this->line(sprintf(
                '  [%s] %s → %s%s',
                $label,
                $key,
                $status,
                $errors ? ' ('.array_sum(array_map('count', $errors)).' error(s))' : '',
            ));

            foreach ($errors as $locale => $messages) {
                foreach ($messages as $message) {
                    $this->warn('      '.$locale.': '.$message);
                }
            }

            if ($dryRun) {
                return true;
            }

            $existing?->snapshot(note: 'ייבוא מקובץ');

            $template->deleted_at = null;
            $template->status = $status;
            $template->validation_errors = $errors ?: null;
            $template->last_validated_at = now();
            $template->version = ($template->version ?? 0) + 1;
            $template->save();

            return true;
        });
    }

    /**
     * What status an imported template should land in.
     *
     * An import can promote a template to active only when asked to and only
     * when it validates; it can always demote one that has broken. The
     * asymmetry is the point — this runs unattended in a deploy.
     */
    private function resolveStatus(?EmailTemplate $existing, array $errors): string
    {
        if ($errors !== []) {
            return EmailTemplate::STATUS_DRAFT;
        }

        if ($this->option('activate')) {
            return EmailTemplate::STATUS_ACTIVE;
        }

        return $existing?->status ?? EmailTemplate::STATUS_DRAFT;
    }
}
