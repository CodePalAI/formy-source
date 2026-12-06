<?php

namespace App\Console\Commands\Studio;

use App\Logging\BoundedLineFormatter;
use App\Models\User;
use App\Service\Admin\AdminAuditLogger;
use App\Service\Studio\Power\StudioPower;
use App\Service\Studio\Power\StudioPowerMode;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;
use RuntimeException;
use Throwable;

/**
 * Every minute: Document Studio's power switch decides how many docs engines
 * and documents workers run, and changes them if it should
 * ({@see StudioPower::reconcile()}). It logs a heartbeat and the counts as
 * `<name> <number>` lines for the alarms' metric filters, and prints a line
 * only when it changed something. In `fixed` it keeps the counts the deploy
 * set: back up at once, and back down once no work in hand needs more.
 *
 * `--status` prints where the switch stands and what runs, and changes nothing.
 *
 * `--set=<mode> --by=<admin email>` moves the switch as the admin page does,
 * for when the page cannot be used: saved, audited under that admin, and
 * acted on at once.
 */
class StudioPowerCommand extends Command
{
    protected $signature = 'studio:power
                            {--status : Print the switch, what runs and why, and change nothing}
                            {--set= : Move the switch to fixed, off, auto or always_on, as the admin page does}
                            {--by= : With --set, the email of the Formy admin the change is audited under}
                            {--note= : With --set, why}';

    protected $description = 'Decide how many Document Studio engines and documents workers run (the power switch).';

    public function handle(StudioPower $power): int
    {
        if ($this->option('set') !== null) {
            $result = $this->moveSwitch($power);
            if ($result !== self::SUCCESS || ! $this->option('status')) {
                return $result;
            }
        }

        if ($this->option('status')) {
            $this->line((string) json_encode($power->status(), JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));

            return self::SUCCESS;
        }

        try {
            $result = $power->reconcile();
        } catch (Throwable $exception) {
            // No heartbeat this minute: StudioPowerHeartbeat's alarm notices a controller that keeps failing.
            Log::error('studio.power.tick_failed', ['exception' => $exception::class, 'error' => mb_substr($exception->getMessage(), 0, 500)]);
            $this->error('Studio power: ' . self::quoted($exception));

            return self::FAILURE;
        }

        if (($result['change'] ?? null) !== null) {
            $change = $result['change'];
            $this->info(sprintf(
                'Studio power (%s): engines %d -> %d, workers %d -> %d (%s).',
                $change['mode'],
                $change['from']['engines'],
                $change['to']['engines'],
                $change['from']['workers'],
                $change['to']['workers'],
                $change['reason'],
            ));
        }

        return self::SUCCESS;
    }

    /**
     * The admin page's switch ({@see \App\Http\Controllers\Admin\Backoffice\StudioPowerController::update()})
     * from the command line: the same checks, the same audit entry, under the
     * admin named by --by, and the same change at once.
     */
    private function moveSwitch(StudioPower $power): int
    {
        $mode = StudioPowerMode::tryFrom(trim((string) $this->option('set')));
        if ($mode === null) {
            $this->error('--set takes one of: ' . implode(', ', StudioPowerMode::values()) . '.');

            return self::FAILURE;
        }

        $email = trim((string) $this->option('by'));
        $admin = $email === '' ? null : User::query()->where('email', $email)->first();
        if ($admin === null || ! $admin->admin) {
            $this->error('--by takes the email of a Formy admin, whom the change is audited under.');

            return self::FAILURE;
        }

        $note = $this->option('note');
        if ($note !== null && mb_strlen((string) $note) > 500) {
            $this->error('--note takes at most 500 characters.');

            return self::FAILURE;
        }

        $before = $power->settings()->record();
        try {
            $after = $power->settings()->update($mode, $admin, $note === null ? null : (string) $note);
        } catch (RuntimeException $exception) {
            $this->error('Studio power: ' . self::quoted($exception));

            return self::FAILURE;
        }

        AdminAuditLogger::log(
            'studio_power.update',
            actor: $admin,
            summary: $before['mode'] !== $after['mode']
                ? "Document Studio power switched from {$before['mode']} to {$after['mode']}"
                : "Document Studio power note changed ({$after['mode']})",
            meta: ['before' => $before, 'after' => $after, 'via' => 'artisan'],
        );
        $this->info(sprintf('Studio power: %s -> %s, audited under %s.', $before['mode'], $after['mode'], $admin->email));

        try {
            $change = $power->reconcile(source: 'cli:studio:power')['change'] ?? null;
        } catch (Throwable $exception) {
            // Saved all the same: the controller acts on it within a minute.
            Log::warning('studio.power.apply_failed', ['source' => 'cli:studio:power', 'exception' => $exception::class, 'error' => mb_substr($exception->getMessage(), 0, 300)]);
            $this->warn('Saved, but not applied yet (' . self::quoted($exception, 300) . '). The controller applies it within a minute.');

            return self::SUCCESS;
        }

        $this->line($change === null
            ? 'What runs already matches it.'
            : sprintf(
                'Applied: engines %d -> %d, workers %d -> %d (%s).',
                $change['from']['engines'],
                $change['to']['engines'],
                $change['from']['workers'],
                $change['to']['workers'],
                $change['reason'],
            ));

        return self::SUCCESS;
    }

    /**
     * An exception's message as console output prints it, which reaches the
     * scheduler's log group without the log formatter: on one bounded line,
     * and in double quotes, so the line never ends in the message's own last
     * words. The metric filters on that group read a line's end
     * (infra/terraform/alarms.tf, "StudioPowerHeartbeat 1").
     */
    private static function quoted(Throwable $exception, int $bytes = 500): string
    {
        return '"' . str_replace('"', "'", BoundedLineFormatter::oneLine($exception->getMessage(), $bytes)) . '"';
    }
}
