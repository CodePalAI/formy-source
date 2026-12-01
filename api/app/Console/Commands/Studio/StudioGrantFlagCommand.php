<?php

namespace App\Console\Commands\Studio;

use App\Models\Studio\StudioWorkspaceAccess;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Audit\AuditLogger;
use App\Service\FeatureFlags\FeatureFlags;
use App\Service\Studio\StudioAccess;
use Illuminate\Console\Command;
use Illuminate\Support\Collection;

/**
 * Hand the `document_studio` account flag to the administrators of the
 * workspaces the studio is open for, so the flag, not the pilot's
 * allowlist, keeps it open.
 *
 *   php artisan studio:grant-flag --dry-run         (every workspace in studio_workspace_access)
 *   php artisan studio:grant-flag 404 515           (these workspaces)
 *   php artisan studio:grant-flag 404 --revoke      (take it back)
 *   php artisan studio:grant-flag --user=owner@btl.test --user=17   (these accounts, staff included)
 *
 * An account flag opens the studio in every workspace its holder
 * administers. Formy staff accounts are left out of a workspace's
 * administrators: the panel refuses flags on them, and staff open the studio
 * anyway. An account named with --user is changed whoever it is, so a staff
 * account that owns a demo workspace can give it `features.document_studio`.
 * Each change is recorded in the audit log; a second run changes nothing.
 */
class StudioGrantFlagCommand extends Command
{
    protected $signature = 'studio:grant-flag
                            {workspace?* : Workspace ids; none for every workspace the studio is open for (unless --user is given)}
                            {--user=* : An account (id or email) to change directly, Formy staff included}
                            {--revoke : Take the flag back instead}
                            {--note= : Why, kept with each grant}
                            {--dry-run : Say what would change, and change nothing}';

    protected $description = 'Give (or take back) the document_studio flag to the administrators of studio workspaces.';

    public function handle(): int
    {
        $users = [];
        foreach (array_filter(array_map('strval', (array) $this->option('user')), static fn (string $target) => trim($target) !== '') as $target) {
            $user = ctype_digit(trim($target))
                ? User::query()->find((int) $target)
                : User::query()->where('email', strtolower(trim($target)))->first();
            if ($user === null) {
                $this->error("No account [{$target}]; nothing was changed.");

                return self::FAILURE;
            }
            $users[$user->id] = $user;
        }

        $ids = array_map('intval', array_filter((array) $this->argument('workspace'), static fn ($id) => ctype_digit((string) $id)));
        $workspaces = match (true) {
            $ids !== [] => Workspace::query()->whereIn('id', $ids)->orderBy('id')->get(),
            $users !== [] => collect(),
            default => Workspace::query()->whereIn('id', StudioWorkspaceAccess::query()->select('workspace_id'))->orderBy('id')->get(),
        };

        if ($users === [] && $workspaces->isEmpty()) {
            $this->error($ids === [] ? 'The studio is not open for any workspace.' : 'No such workspace.');

            return self::FAILURE;
        }

        $enable = ! $this->option('revoke');
        $dryRun = (bool) $this->option('dry-run');
        $rows = [];

        foreach ($users as $user) {
            $rows[] = ['-', '(named account)', $user->email, $this->change(null, $user, $enable, $dryRun, named: true)];
        }
        foreach ($workspaces as $workspace) {
            foreach ($this->administrators($workspace) as $user) {
                $rows[] = [$workspace->id, $workspace->name, $user->email, $this->change($workspace, $user, $enable, $dryRun)];
            }
        }

        $this->table(['Workspace', 'Name', 'Administrator', $dryRun ? 'Would' : 'Done'], $rows);

        return self::SUCCESS;
    }

    private function change(?Workspace $workspace, User $user, bool $enable, bool $dryRun, bool $named = false): string
    {
        if ($user->admin && ! $named) {
            return 'skipped: Formy staff';
        }
        if (FeatureFlags::userHas($user, StudioAccess::FEATURE) === $enable) {
            return $enable ? 'already holds it' : 'does not hold it';
        }
        if ($dryRun) {
            return $enable ? 'grant' : 'revoke';
        }

        $note = $this->option('note') ?? ($workspace !== null ? 'Document Studio, workspace ' . $workspace->id : 'Document Studio, named account');
        FeatureFlags::set($user, StudioAccess::FEATURE, $enable, null, $note);
        AuditLogger::record('user.feature_flag', [
            'actor' => null,
            'workspace_id' => $workspace?->id,
            'target' => $user,
            'summary' => $enable ? 'Feature flag enabled (console)' : 'Feature flag disabled (console)',
            'meta' => ['flag' => StudioAccess::FEATURE, 'enabled' => $enable, 'note' => $note]
                + ($named ? ['named' => true, 'staff' => (bool) $user->admin] : []),
        ]);

        return $enable ? 'granted' : 'revoked';
    }

    /** @return Collection<int, User> */
    private function administrators(Workspace $workspace): Collection
    {
        return $workspace->users()->wherePivot('role', User::ROLE_ADMIN)->orderBy('users.id')->get();
    }
}
