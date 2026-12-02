<?php

namespace App\Console\Commands;

use App\Models\User;
use App\Models\Workspace;
use App\Service\Plans\PlanPolicy;
use App\Service\Plans\SignatureQuotaAlerts;
use Illuminate\Console\Command;

/**
 * Tell an account when its signed-document balance is running out, before it
 * runs out mid-send.
 *
 * The alternative — which is what we shipped until now — is that the first
 * time an owner learns about the limit is a `PlanLimitException` thrown at the
 * moment they press send on a batch of 200 contracts. That is the worst
 * possible moment to discover it, and it is also the worst moment to ask
 * someone to upgrade.
 *
 * The balance is checked at the write that consumed a document
 * ({@see \App\Jobs\Billing\CheckSignatureQuotaThresholds}); this daily run is
 * the backstop for anything that check missed. Both go through
 * {@see SignatureQuotaAlerts}, whose unique index keeps them from ever sending
 * the same warning twice, and which explains what happens when one write
 * crosses both thresholds at once.
 *
 * Notified per **billing account**, not per workspace: quota is pooled across
 * every workspace an owner administers (see {@see PlanPolicy::quotaWorkspaceIds()}),
 * so mailing per workspace would send the same person the same warning three
 * times for one balance.
 */
class NotifySignatureQuota extends Command
{
    protected $signature = 'formy:notify-signature-quota
                            {--dry-run : Report what would be sent without sending or recording anything}';

    protected $description = 'Warn account owners whose signed-document allowance is running low';

    public function handle(SignatureQuotaAlerts $alerts): int
    {
        if (SignatureQuotaAlerts::thresholds() === []) {
            $this->info('signature quota alerts: no thresholds configured, nothing to do');

            return self::SUCCESS;
        }

        $dryRun = (bool) $this->option('dry-run');
        $sent = 0;
        $skipped = 0;

        // Only workspace admins can be a quota owner, so only they can be the
        // account a warning belongs to. Chunked by id because this walks the
        // whole customer base once a day.
        User::query()
            ->whereHas('workspaces', fn ($query) => $query->where('user_workspace.role', 'admin'))
            ->chunkById(200, function ($users) use ($alerts, $dryRun, &$sent, &$skipped): void {
                foreach ($users as $user) {
                    $workspace = $this->ownedWorkspace($user);
                    $result = $workspace instanceof Workspace ? $alerts->evaluate($user, $workspace, $dryRun) : null;

                    if ($result !== null && $dryRun) {
                        $this->line("would warn user {$result['user_id']}: {$result['used']}/{$result['allowance']} ({$result['percent']}%) at {$result['threshold']}%");
                    }

                    $result !== null ? $sent++ : $skipped++;
                }
            });

        $prefix = $dryRun ? 'signature quota alerts (dry run)' : 'signature quota alerts';
        $this->info("{$prefix}: {$sent} sent, {$skipped} skipped");

        return self::SUCCESS;
    }

    /**
     * A workspace whose balance is genuinely *this user's* to worry about.
     *
     * Not simply their first admin workspace. `quotaOwner()` resolves to the
     * highest-tier admin, so somebody who administers their own Lite workspace
     * and was also invited as an admin to a colleague's Pro one is not the
     * quota owner of the colleague's. Testing only the lowest-id workspace and
     * giving up would mute that person's own balance warning permanently —
     * they would pass 80% and 100% of their own allowance in silence.
     *
     * So: walk their admin workspaces and take the first they actually pay
     * for. Across those, allowance and usage are account-pooled and identical,
     * which is why any one of them will do once it qualifies.
     */
    private function ownedWorkspace(User $user): ?Workspace
    {
        $workspaces = $user->workspaces()
            ->wherePivot('role', 'admin')
            ->orderBy('workspaces.id')
            ->get();

        foreach ($workspaces as $workspace) {
            $owner = PlanPolicy::quotaOwner($workspace);

            if ($owner && (int) $owner->id === (int) $user->id) {
                return $workspace;
            }
        }

        return null;
    }
}
