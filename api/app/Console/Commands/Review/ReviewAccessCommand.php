<?php

namespace App\Console\Commands\Review;

use App\Models\Review\ReviewWorkspaceAccess;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Audit\AuditLogger;
use App\Service\Review\ReviewAccess;
use Illuminate\Console\Command;
use Illuminate\Support\Collection;

/**
 * Open or close "עין שנייה" (proposal review) for a workspace.
 *
 *   php artisan review:access 42 --enable --note="pilot"
 *   php artisan review:access --user=owner@example.com --enable   (every workspace that account administers)
 *   php artisan review:access --user=17 --disable
 *   php artisan review:access 42 --disable
 *   php artisan review:access --list
 *
 * Closing access hides the screen and stops new checks; it deletes nothing.
 */
class ReviewAccessCommand extends Command
{
    protected $signature = 'review:access
                            {workspace? : Workspace id, or the email of a user whose administered workspaces to change}
                            {--user=* : An account (id or email): change every workspace it administers}
                            {--enable : Open the proposal review}
                            {--disable : Close the proposal review}
                            {--list : List the workspaces that have access}
                            {--note= : Why, recorded with the grant}';

    protected $description = 'Open or close "עין שנייה" (proposal review) for a workspace (or list who has it).';

    public function handle(ReviewAccess $access): int
    {
        if ($this->option('list')) {
            return $this->list();
        }

        $target = (string) $this->argument('workspace');
        $users = array_values(array_filter(array_map('trim', (array) $this->option('user')), fn ($user) => $user !== ''));
        $enable = (bool) $this->option('enable');
        $disable = (bool) $this->option('disable');

        if (($target === '' && $users === []) || $enable === $disable) {
            $this->error('Name a workspace (or --user) and exactly one of --enable or --disable (or use --list).');

            return self::FAILURE;
        }

        $workspaces = collect();
        if ($target !== '') {
            $found = $this->workspaces($target);
            if ($found->isEmpty()) {
                $this->error("No workspace found for [{$target}].");

                return self::FAILURE;
            }
            $workspaces = $workspaces->merge($found);
        }
        foreach ($users as $user) {
            $found = $this->administered($user);
            if ($found->isEmpty()) {
                $this->error("No account, or no workspace it administers, for [{$user}].");

                return self::FAILURE;
            }
            $workspaces = $workspaces->merge($found);
        }

        foreach ($workspaces->unique('id') as $workspace) {
            $existing = ReviewWorkspaceAccess::query()->find($workspace->id);

            if ($enable && $existing !== null) {
                $access->enable($workspace, null, $this->option('note') ?? $existing->note);
                $this->info(sprintf('The proposal review was already open for workspace %d (%s), since %s.', $workspace->id, $workspace->name, optional($existing->enabled_at)->toDateTimeString() ?? 'an unknown date'));

                continue;
            }

            if (! $enable && $existing === null) {
                $this->info(sprintf('The proposal review was not open for workspace %d (%s); nothing to close.', $workspace->id, $workspace->name));

                continue;
            }

            if ($enable) {
                $access->enable($workspace, null, $this->option('note'));
            } else {
                $access->disable($workspace);
            }

            AuditLogger::record($enable ? 'workspace.review_access_enabled' : 'workspace.review_access_disabled', [
                'actor' => null,
                'workspace_id' => $workspace->id,
                'target' => $workspace,
                'summary' => $enable ? 'Proposal review opened (console)' : 'Proposal review closed (console)',
                'meta' => ['note' => $this->option('note')],
            ]);

            $this->info(sprintf('%s the proposal review for workspace %d (%s).', $enable ? 'Opened' : 'Closed', $workspace->id, $workspace->name));
        }

        return self::SUCCESS;
    }

    /** @return Collection<int, Workspace> */
    private function workspaces(string $target): Collection
    {
        if (ctype_digit($target)) {
            return Workspace::query()->whereKey((int) $target)->get();
        }

        return str_contains($target, '@') ? $this->administered($target) : collect();
    }

    /** @return Collection<int, Workspace> */
    private function administered(string $user): Collection
    {
        $account = ctype_digit($user)
            ? User::query()->find((int) $user)
            : User::query()->where('email', strtolower(trim($user)))->first();

        return $account === null
            ? collect()
            : $account->workspaces()->wherePivot('role', User::ROLE_ADMIN)->get();
    }

    private function list(): int
    {
        $rows = ReviewWorkspaceAccess::query()
            ->with(['workspace:id,name', 'enabledBy:id,email'])
            ->orderBy('enabled_at')
            ->get()
            ->map(fn (ReviewWorkspaceAccess $access) => [
                $access->workspace_id,
                $access->workspace?->name ?? '(deleted)',
                optional($access->enabled_at)->toDateTimeString(),
                $access->enabledBy?->email ?? 'console',
                $access->note ?? '',
            ]);

        if ($rows->isEmpty()) {
            $this->line('No workspace has proposal review access.');

            return self::SUCCESS;
        }

        $this->table(['Workspace', 'Name', 'Enabled at', 'By', 'Note'], $rows->all());

        return self::SUCCESS;
    }
}
