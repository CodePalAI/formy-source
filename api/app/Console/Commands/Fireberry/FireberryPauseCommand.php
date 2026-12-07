<?php

namespace App\Console\Commands\Fireberry;

use App\Models\User;
use App\Service\Admin\AdminAuditLogger;
use App\Service\Fireberry\FireberryPause;
use Illuminate\Console\Command;
use RuntimeException;

/**
 * Stops Formy for Fireberry at once, without a deploy or a re-seal, or lets it
 * run again as the deployment configures it, or says which.
 *
 *   php artisan fireberry:pause --status
 *   php artisan fireberry:pause --on  --by=<admin email> --note=<why>
 *   php artisan fireberry:pause --off --by=<admin email> --note=<why>
 *
 * Paused, every Fireberry gate closes exactly as with
 * FIREBERRY_INTEGRATION_ENABLED=false: the components show "Formy לא זמין
 * כרגע", sign-in and sessions are refused, background write-back and trial
 * recaps wait. Fill links already sent keep opening and completing.
 * Resuming hands every open return back to background write-back. Every
 * switch is audited under the admin named by --by, with the note.
 */
class FireberryPauseCommand extends Command
{
    protected $signature = 'fireberry:pause
        {--on : pause Formy for Fireberry, as FIREBERRY_INTEGRATION_ENABLED=false does}
        {--off : resume it, as the deployment configures it}
        {--status : say whether it is paused (changes nothing)}
        {--by= : the email of the Formy admin the switch is audited under}
        {--note= : why, for the audit trail (required with --on and --off)}';

    protected $description = 'Pauses Formy for Fireberry without a deploy or a re-seal, resumes it, or says whether it is paused';

    public function handle(): int
    {
        $on = (bool) $this->option('on');
        $off = (bool) $this->option('off');

        if ($on && $off) {
            $this->error('Choose one of --on and --off.');

            return self::FAILURE;
        }

        if ($on || $off) {
            $email = trim((string) $this->option('by'));
            $admin = $email === '' ? null : User::query()->where('email', $email)->first();
            if ($admin === null || ! $admin->admin) {
                $this->error('--by takes the email of a Formy admin, whom the switch is audited under.');

                return self::FAILURE;
            }

            $note = trim((string) $this->option('note'));
            if ($note === '' || mb_strlen($note) > 500) {
                $this->error('--note says why, in at most 500 characters.');

                return self::FAILURE;
            }

            // Audited first: a switch that cannot be recorded is not made.
            try {
                $result = FireberryPause::switch($on, $admin, $note, fn (array $before, array $after): bool => AdminAuditLogger::log(
                    $on ? 'fireberry.pause' : 'fireberry.resume',
                    actor: $admin,
                    summary: ($on ? 'Formy for Fireberry paused: ' : 'Formy for Fireberry resumed: ') . $note,
                    meta: ['before' => $before, 'after' => $after, 'via' => 'artisan'],
                ) !== null);
            } catch (RuntimeException $exception) {
                $this->error($exception->getMessage() . ' Nothing changed.');

                return self::FAILURE;
            }
            $this->info(sprintf(
                'Formy for Fireberry %s, audited under %s.%s',
                $on ? 'paused' : 'resumed',
                $admin->email,
                match (true) {
                    $on => '',
                    ! (bool) config('fireberry.enabled', false) => ' FIREBERRY_INTEGRATION_ENABLED is false, so no return was handed back: run --off again once it is on.',
                    default => " {$result['redispatched']} open return(s) handed back to background write-back.",
                },
            ));
        }

        $state = FireberryPause::stored();
        $configured = (bool) config('fireberry.enabled', false);
        $this->line(sprintf(
            'pause: %s%s',
            $state['paused'] ? 'on' : 'off',
            isset($state['at']) ? sprintf(' (since %s, by %s: %s)', $state['at'], $state['by'] ?? '?', $state['note'] ?? '') : ' (never switched)',
        ));
        $this->line('config: FIREBERRY_INTEGRATION_ENABLED=' . ($configured ? 'true' : 'false'));
        $this->line('fireberry: ' . ($configured && ! $state['paused'] ? 'on' : 'off'));

        return self::SUCCESS;
    }
}
