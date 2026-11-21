<?php

namespace App\Console\Commands\Studio;

use App\Models\Studio\StudioWorkspaceAccess;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Audit\AuditLogger;
use App\Service\Studio\StudioAccess;
use Illuminate\Console\Command;
use Illuminate\Support\Collection;

/**
 * Open or close the Document Studio for a workspace.
 *
 *   php artisan studio:access 42 --enable --note="BTL demo"
 *   php artisan studio:access owner@example.com --enable   (every workspace that account administers)
 *   php artisan studio:access 42 --disable
 *   php artisan studio:access --list
 *
 * Closing access hides the studio; it deletes nothing.
 */
class StudioAccessCommand extends Command
{
    protected $signature = 'studio:access
                            {workspace? : Workspace id, or the email of a user whose administered workspaces to change}
                            {--enable : Open the studio}
                            {--disable : Close the studio}
                            {--list : List the workspaces that have access}
                            {--note= : Why, recorded with the grant}';

    protected $description = 'Open or close the Document Studio for a workspace (or list who has it).';

    public function handle(StudioAccess $access): int
    {
        if ($this->option('list')) {
            return $this->list();
        }

        $target = (string) $this->argument('workspace');
        $enable = (bool) $this->option('enable');
        $disable = (bool) $this->option('disable');

        if ($target === '' || $enable === $disable) {
            $this->error('Name a workspace and exactly one of --enable or --disable (or use --list).');

            return self::FAILURE;
        }

        $workspaces = $this->workspaces($target);

        if ($workspaces->isEmpty()) {
            $this->error("No workspace found for [{$target}].");

            return self::FAILURE;
        }

        foreach ($workspaces as $workspace) {
            $existing = StudioWorkspaceAccess::query()->find($workspace->id);

            if ($enable && $existing !== null) {
                $access->enable($workspace, null, $this->option('note') ?? $existing->note);
                $this->info(sprintf('The studio was already open for workspace %d (%s), since %s.', $workspace->id, $workspace->name, optional($existing->enabled_at)->toDateTimeString() ?? 'an unknown date'));

                continue;
            }

            if (! $enable && $existing === null) {
                $this->info(sprintf('The studio was not open for workspace %d (%s); nothing to close.', $workspace->id, $workspace->name));

                continue;
            }

            if ($enable) {
                $access->enable($workspace, null, $this->option('note'));
            } else {
                $access->disable($workspace);
            }

            AuditLogger::record($enable ? 'workspace.studio_access_enabled' : 'workspace.studio_access_disabled', [
                'actor' => null,
                'workspace_id' => $workspace->id,
                'target' => $workspace,
                'summary' => $enable ? 'Document Studio opened (console)' : 'Document Studio closed (console)',
                'meta' => ['note' => $this->option('note')],
            ]);

            $this->info(sprintf('%s the studio for workspace %d (%s).', $enable ? 'Opened' : 'Closed', $workspace->id, $workspace->name));
        }

        return self::SUCCESS;
    }

    /** @return Collection<int, Workspace> */
    private function workspaces(string $target): Collection
    {
        if (ctype_digit($target)) {
            return Workspace::query()->whereKey((int) $target)->get();
        }

        if (str_contains($target, '@')) {
            $user = User::query()->where('email', strtolower(trim($target)))->first();

            return $user === null
                ? collect()
                : $user->workspaces()->wherePivot('role', User::ROLE_ADMIN)->get();
        }

        return collect();
    }

    private function list(): int
    {
        $rows = StudioWorkspaceAccess::query()
            ->with(['workspace:id,name', 'enabledBy:id,email'])
            ->orderBy('enabled_at')
            ->get()
            ->map(fn (StudioWorkspaceAccess $access) => [
                $access->workspace_id,
                $access->workspace?->name ?? '(deleted)',
                optional($access->enabled_at)->toDateTimeString(),
                $access->enabledBy?->email ?? 'console',
                $access->note ?? '',
            ]);

        if ($rows->isEmpty()) {
            $this->line('No workspace has studio access.');

            return self::SUCCESS;
        }

        $this->table(['Workspace', 'Name', 'Enabled at', 'By', 'Note'], $rows->all());

        return self::SUCCESS;
    }
}
