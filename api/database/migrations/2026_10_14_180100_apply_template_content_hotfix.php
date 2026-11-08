<?php

use App\Console\Commands\Formy\ApplyTemplateContentCommand;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Log;
use Symfony\Component\Console\Output\BufferedOutput;

/**
 * Brings the API rows of ten house templates in line with the copy their pages
 * already render: car-sale (no "legally binding" claim), the five vehicle
 * templates (odometer, not speedometer), form-101, form-116, form-119, and the
 * rental agreement (without the dropped Electronic Signature Law FAQ entries).
 * The data file is the page render exported at the commit it names. It also
 * moves field ids off the guide anchors they duplicated in form-1345, form-135,
 * form-5329, the health declaration, the employment agreement and the
 * termination letter, whose entries carry only `structure`.
 *
 * Only rows that are still exactly as seeded are written, timestamps stay as
 * they were, and every change is logged as a diff. `down()` restores the
 * snapshotted values of any row that still holds this file's copy.
 */
return new class () extends Migration {
    private const FILE = 'data/forms/templates/content-hotfix-2026-10-14.json';

    public function up(): void
    {
        $this->runCommand([]);
    }

    public function down(): void
    {
        $this->runCommand(['--rollback' => true]);
    }

    /**
     * @param  array<string, mixed>  $options
     */
    private function runCommand(array $options): void
    {
        $output = new BufferedOutput();
        $status = Artisan::call(
            ApplyTemplateContentCommand::class,
            ['file' => resource_path(self::FILE)] + $options,
            $output,
        );

        foreach (preg_split('/\R/', trim($output->fetch())) ?: [] as $line) {
            if ($line !== '') {
                Log::info("Template content hotfix: {$line}");
            }
        }

        if ($status !== 0) {
            throw new RuntimeException('formy:apply-template-content failed for ' . self::FILE . '; see the log.');
        }
    }
};
