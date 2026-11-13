<?php

namespace App\Console\Commands\Studio;

use App\Models\Workspace;
use App\Service\Audit\AuditLogger;
use App\Service\Studio\StudioProfile;
use Illuminate\Console\Command;
use InvalidArgumentException;

/**
 * A library's own studio profile: its request bar's examples, the statutory
 * phrases a change of its names keeps, the names counted whenever they
 * occur, and the emblem a logo change puts in.
 *
 *   php artisan studio:profile 404 --file=resources/studio/profiles/btl.json
 *   php artisan studio:profile 404 --examples-file=examples.txt   (one per line, or a JSON list)
 *   php artisan studio:profile 404 --show
 *   php artisan studio:profile 404 --reset                       (back to the generic set)
 *
 * A file sets the keys it has: examples, protected_phrases, terms,
 * equivalents (the organisation's names in Hebrew and Arabic, each
 * {"he", "ar"}), logo, logo_alt_he. Each change is audited; the same file
 * twice changes nothing.
 */
class StudioProfileCommand extends Command
{
    protected $signature = 'studio:profile
                            {workspace : Workspace id}
                            {--file= : A JSON profile (examples, protected_phrases, terms, equivalents, logo, logo_alt_he)}
                            {--examples-file= : The request bar\'s examples, one per line or a JSON list}
                            {--show : Print the profile and change nothing}
                            {--reset : Remove the profile: the generic examples, derived phrases, no emblem}';

    protected $description = 'Set (or show) a Document Studio workspace\'s profile: its example requests, protected phrases and emblem.';

    public function handle(StudioProfile $profile): int
    {
        $workspace = Workspace::query()->find((int) $this->argument('workspace'));
        if ($workspace === null) {
            $this->error('No such workspace.');

            return self::FAILURE;
        }

        if ($this->option('show')) {
            $this->line((string) json_encode($profile->get($workspace) + ['examples_shown' => $profile->examples($workspace)], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));

            return self::SUCCESS;
        }

        try {
            $changes = $this->changes();
        } catch (InvalidArgumentException $exception) {
            $this->error($exception->getMessage());

            return self::FAILURE;
        }
        if ($changes === []) {
            $this->error('Give --file, --examples-file, --reset or --show.');

            return self::FAILURE;
        }

        $before = $profile->get($workspace);
        try {
            $after = $profile->put($workspace, $changes);
        } catch (InvalidArgumentException $exception) {
            $this->error($exception->getMessage());

            return self::FAILURE;
        }

        if ($after == $before) {
            $this->info("Workspace {$workspace->id} already has this profile; nothing changed.");

            return self::SUCCESS;
        }

        AuditLogger::record('workspace.studio_profile', [
            'actor' => null,
            'workspace_id' => $workspace->id,
            'target' => $workspace,
            'summary' => 'Document Studio profile set (console)',
            'meta' => ['keys' => array_keys($changes)],
        ]);
        $this->info("Workspace {$workspace->id}: " . (string) json_encode($after, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));

        return self::SUCCESS;
    }

    /**
     * @return array<string, mixed>
     *
     * @throws InvalidArgumentException
     */
    private function changes(): array
    {
        if ($this->option('reset')) {
            return ['examples' => null, 'protected_phrases' => null, 'terms' => null, 'equivalents' => null, 'logo' => null, 'logo_alt_he' => null];
        }

        $changes = [];
        if (is_string($file = $this->option('file')) && $file !== '') {
            $profile = json_decode($this->read($file), true);
            if (! is_array($profile) || array_is_list($profile)) {
                throw new InvalidArgumentException("{$file} is not a JSON profile object");
            }
            $changes = $profile;
        }
        if (is_string($file = $this->option('examples-file')) && $file !== '') {
            $text = $this->read($file);
            $list = json_decode($text, true);
            $changes['examples'] = is_array($list) ? $list : preg_split('/\R/u', $text);
        }

        return $changes;
    }

    /** @throws InvalidArgumentException */
    private function read(string $file): string
    {
        $path = is_file($file) ? $file : base_path($file);
        if (! is_file($path)) {
            throw new InvalidArgumentException("No file {$file}");
        }

        return (string) file_get_contents($path);
    }
}
