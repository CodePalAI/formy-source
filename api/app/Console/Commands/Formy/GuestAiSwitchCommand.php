<?php

namespace App\Console\Commands\Formy;

use App\Service\AI\Guest\GuestAiBudget;
use App\Service\AI\Guest\GuestAiSwitch;
use App\Service\AI\GuestAiAvailability;
use Illuminate\Console\Command;

/**
 * The no-signup converter's off switch, from a shell: `pause` stops new
 * conversions within half a minute and stays until `resume`.
 */
class GuestAiSwitchCommand extends Command
{
    protected $signature = 'formy:guest-ai
        {action=status : status, pause or resume}
        {--reason= : Why, recorded with the pause}';

    protected $description = 'Show, pause or resume the no-signup AI converter';

    public function handle(GuestAiSwitch $switch, GuestAiBudget $budget): int
    {
        $action = (string) $this->argument('action');

        if ($action === 'pause') {
            $switch->pause((string) ($this->option('reason') ?: 'manual (cli)'));
        } elseif ($action === 'resume') {
            $switch->resume();
        } elseif ($action !== 'status') {
            $this->error('The action is status, pause or resume.');

            return self::INVALID;
        }

        $this->line(json_encode([
            'status' => GuestAiAvailability::status(),
            'pause' => $switch->state(),
            'today' => $budget->snapshot(),
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));

        return self::SUCCESS;
    }
}
