<?php

use App\Console\Commands\Formy\ApplyTemplateContentCommand;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Log;
use Symfony\Component\Console\Output\BufferedOutput;

/**
 * Brings production template rows in line with their content files (the
 * rows-vs-files refresh). 14 rows, by id:
 *
 * - Tier T: form-1345's description, whose security line now says what Formy
 *   encrypts: stored data, and the traffic between the browser and Formy
 *   (FORMY-TLS-CLAIM-SCOPE).
 * - Tier A: ten rows take their content file's fallback, which the template
 *   page already shows: the descriptions of form-101, termination-letter,
 *   game-merchandise-purchase, photo-video-publication-consent, event-rsvp,
 *   cosmetic-treatment-health-declaration, annual-activity-registration and
 *   event-equipment-rental, event-equipment-rental's questions, and the
 *   structure of event-exhibitor-application and instrument-calibration-log.
 * - Tier B: car-sale, rental and employment agreement keep their own text and
 *   change only links that now redirect or are gone.
 *
 * Only the `templates` rows change. No schema, customer forms, signatures,
 * PDFs or emails change.
 *
 * The existing command requires production id/slug, creator, seed timestamp
 * and every expected-before hash to match, rechecking under the write lock.
 * It preserves timestamps, logs each diff and snapshots replaced columns.
 * `down()` restores only snapshotted fields while all after columns still
 * match; production reversal requires a reviewed forward release instead.
 */
return new class () extends Migration {
    private const FILE = 'data/forms/templates/content-refresh-2026-12-01.json';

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
