<?php

namespace App\Console\Commands\Studio;

use App\Models\Studio\StudioTemplate;
use App\Models\Workspace;
use Illuminate\Console\Command;

/**
 * Seed a workspace's default form template with the National Insurance
 * Institute's settings (no base DOCX: the engine builds the page from the
 * settings, uses its bundled new emblem when no logo is set, and its own
 * standard declaration unless the template sets one).
 *
 *   php artisan studio:template 42
 */
class StudioTemplateCommand extends Command
{
    protected $signature = 'studio:template {workspace : Workspace id} {--force : Replace an existing default template}';

    protected $description = 'Seed the default Bituach Leumi form template (settings only) for a Document Studio workspace.';

    public const BTL_SETTINGS = [
        'org_name' => 'הביטוח הלאומי',
        'administration_lines' => ['מינהל משאבי אנוש'],
        'footer_note' => null,
        'gender_note' => 'טופס זה מנוסח בלשון זכר אך פונה לנשים ולגברים כאחד',
        'form_code_prefix' => 'בל/',
        'page_size' => 'A4',
        'scan_box' => true,
        'receipt_stamp' => true,
        'description' => 'כותרת עם סמל הביטוח הלאומי, הצהרה סטנדרטית ומספר טופס בל/',
    ];

    public function handle(): int
    {
        $workspace = Workspace::find((int) $this->argument('workspace'));

        if ($workspace === null) {
            $this->error('No workspace with id ' . $this->argument('workspace') . '.');

            return self::FAILURE;
        }

        $existing = StudioTemplate::forWorkspace($workspace)->where('is_default', true)->first();

        if ($existing !== null && ! $this->option('force')) {
            $this->info("Workspace {$workspace->id} already has a default template ({$existing->name}). Use --force to replace its settings.");

            return self::SUCCESS;
        }

        $template = $existing ?? new StudioTemplate(['workspace_id' => $workspace->id, 'is_default' => true]);
        $template->forceFill([
            'name' => trans('studio.template.default_name', [], 'he'),
            'settings' => array_merge((array) ($template->settings ?? []), self::BTL_SETTINGS),
            'is_default' => true,
        ])->save();

        $this->info("Default template {$template->id} ready for workspace {$workspace->id}.");

        return self::SUCCESS;
    }
}
