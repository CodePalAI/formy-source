<?php

use App\Console\Commands\Formy\ApplyTemplateContentCommand;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Log;
use Symfony\Component\Console\Output\BufferedOutput;

/**
 * Brings the API rows of six house templates up to the copy their pages render
 * now. The 2026-10-14 hotfix (2026_10_14_180100) wrote each page as it was when
 * that file was cut, and these six pages were revised before it shipped: the
 * rental agreement (its page and FAQ rewritten against the Rental and Loan Law,
 * without the "updated for 2026" and "free" claims of its summary), form-119
 * (the form says that filling it in submits nothing to the Tax Authority, and
 * the declaration covers credit points claimed through another employer), and
 * the vehicle handover, inspection, trade-in and damage report templates (one
 * odometer field, several photos, plan notes).
 *
 * The same command and guards as the hotfix: only rows that are still exactly
 * as seeded are written, timestamps stay as they were, every change is logged
 * as a diff, and the replaced values are kept under this file's name. `down()`
 * gives any row that still holds this file's copy the hotfix's back.
 */
return new class () extends Migration {
    private const FILE = 'data/forms/templates/content-refresh-2026-10-16.json';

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
                Log::info("Template content refresh: {$line}");
            }
        }

        if ($status !== 0) {
            throw new RuntimeException('formy:apply-template-content failed for ' . self::FILE . '; see the log.');
        }
    }
};
