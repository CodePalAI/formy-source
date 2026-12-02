<?php

namespace App\Console\Commands\Enterprise;

use App\Models\AdminAuditLog;
use App\Models\Enterprise\EnterpriseCustomer;
use App\Models\Enterprise\EnterpriseCustomerUser;
use App\Models\Enterprise\EnterpriseCustomerWorkspace;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Audit\AuditLogger;
use App\Service\Enterprise\EnterpriseContracts;
use App\Service\Enterprise\EnterpriseLinks;
use Illuminate\Console\Command;
use Illuminate\Support\Collection;
use Illuminate\Validation\ValidationException;

/**
 * Put workspaces under an enterprise customer, or take them out, and name
 * the customer's admins.
 *
 *   php artisan formy:enterprise:link btl 41 42 43
 *   php artisan formy:enterprise:link btl --owner=owner@btl.gov.il   (every workspace that account administers)
 *   php artisan formy:enterprise:link btl --admin=owner@btl.gov.il --admin=it@btl.gov.il
 *   php artisan formy:enterprise:link btl 43 --unlink
 *   php artisan formy:enterprise:link btl --list
 *
 * A workspace belongs to one customer at a time; linking one that belongs to
 * another customer is refused. Customer admins see the organisation's usage
 * by user and workspace, get the 80% and 100% alerts and the quarterly
 * report, and the workspaces they create join the contract.
 */
class EnterpriseLinkCommand extends Command
{
    protected $signature = 'formy:enterprise:link
                            {customer : The customer\'s slug or id}
                            {workspaces?* : Workspace ids}
                            {--owner=* : Also every workspace these accounts administer, by email}
                            {--admin=* : Make these accounts customer admins, by email}
                            {--no-alerts : The admins added do not get usage alerts}
                            {--unlink : Take the workspaces out instead}
                            {--list : Show the customer\'s workspaces and admins}
                            {--by= : Email of the staff member doing this, for the audit log}';

    protected $description = 'Link workspaces to an enterprise customer (or unlink them) and name its admins';

    public function handle(EnterpriseLinks $links, EnterpriseContracts $contracts): int
    {
        $customer = $this->customer((string) $this->argument('customer'));
        if ($customer === null) {
            $this->error('No enterprise customer [' . $this->argument('customer') . ']. Create it with formy:enterprise:create.');

            return self::FAILURE;
        }

        if ($this->option('list')) {
            $this->list($customer);

            return self::SUCCESS;
        }

        $actor = null;
        if (($by = trim((string) $this->option('by'))) !== '') {
            $actor = self::userByEmail($by);
            if ($actor === null) {
                $this->error("No user with the email {$by} (--by).");

                return self::FAILURE;
            }
        }

        $workspaces = $this->workspaces();
        if ($workspaces === null) {
            return self::FAILURE;
        }

        $admins = [];
        foreach ((array) $this->option('admin') as $email) {
            $user = self::userByEmail((string) $email);
            if ($user === null) {
                $this->error("No user with the email {$email} (--admin). They must sign up to Formy first.");

                return self::FAILURE;
            }
            $admins[] = $user;
        }

        if ($workspaces->isEmpty() && $admins === []) {
            $this->error('Name workspace ids, --owner or --admin (or use --list).');

            return self::FAILURE;
        }

        $unlink = (bool) $this->option('unlink');
        $failed = false;

        foreach ($workspaces as $workspace) {
            if ($unlink) {
                $failed = ! $this->unlinkOne($links, $customer, $workspace, $actor) || $failed;
            } else {
                $failed = ! $this->linkOne($links, $customer, $workspace, $actor) || $failed;
            }
        }

        foreach ($admins as $user) {
            $person = EnterpriseCustomerUser::query()->updateOrCreate(
                ['enterprise_customer_id' => $customer->id, 'user_id' => $user->id],
                [
                    'role' => EnterpriseCustomerUser::ROLE_ADMIN,
                    'receives_alerts' => ! $this->option('no-alerts'),
                    'receives_reports' => true,
                ],
            );
            $this->audit('enterprise.person.add', $customer, $actor, "{$user->email} added as {$person->role} (console)", [
                'user_id' => $user->id,
                'role' => $person->role,
            ]);
            $this->info(sprintf('%s is a customer admin of %s.', $user->email, $customer->name));
        }

        $contracts->forgetAll();

        return $failed ? self::FAILURE : self::SUCCESS;
    }

    private function linkOne(EnterpriseLinks $links, EnterpriseCustomer $customer, Workspace $workspace, ?User $actor): bool
    {
        try {
            $link = $links->link($customer, $workspace, $actor, EnterpriseCustomerWorkspace::SOURCE_CLI);
        } catch (ValidationException $exception) {
            $this->error(sprintf('Workspace %d (%s): %s', $workspace->id, $workspace->name, collect($exception->errors())->flatten()->first()));

            return false;
        }

        if (! $link->wasRecentlyCreated) {
            $this->line(sprintf('Workspace %d (%s) was already linked to %s.', $workspace->id, $workspace->name, $customer->name));

            return true;
        }

        $this->audit('enterprise.workspace.link', $customer, $actor, "Workspace {$workspace->name} linked (console)", [
            'workspace_id' => $workspace->id,
        ]);
        $this->info(sprintf('Linked workspace %d (%s) to %s.', $workspace->id, $workspace->name, $customer->name));

        return true;
    }

    private function unlinkOne(EnterpriseLinks $links, EnterpriseCustomer $customer, Workspace $workspace, ?User $actor): bool
    {
        $link = EnterpriseCustomerWorkspace::query()
            ->where('enterprise_customer_id', $customer->id)
            ->where('workspace_id', $workspace->id)
            ->whereNull('unlinked_at')
            ->first();

        if ($link === null) {
            $this->line(sprintf('Workspace %d (%s) is not linked to %s; nothing to do.', $workspace->id, $workspace->name, $customer->name));

            return true;
        }

        $links->unlink($link, $actor);
        $this->audit('enterprise.workspace.unlink', $customer, $actor, "Workspace {$workspace->name} unlinked (console)", [
            'workspace_id' => $workspace->id,
        ]);
        $this->info(sprintf('Unlinked workspace %d (%s) from %s.', $workspace->id, $workspace->name, $customer->name));

        return true;
    }

    /** @return Collection<int, Workspace>|null */
    private function workspaces(): ?Collection
    {
        $workspaces = collect();

        foreach ((array) $this->argument('workspaces') as $id) {
            $id = trim((string) $id);
            $workspace = ctype_digit($id) ? Workspace::query()->find((int) $id) : null;
            if ($workspace === null) {
                $this->error("No workspace with the id [{$id}].");

                return null;
            }
            $workspaces->put($workspace->id, $workspace);
        }

        foreach ((array) $this->option('owner') as $email) {
            $user = self::userByEmail((string) $email);
            if ($user === null) {
                $this->error("No user with the email {$email} (--owner).");

                return null;
            }
            foreach ($user->workspaces()->wherePivot('role', User::ROLE_ADMIN)->get() as $workspace) {
                $workspaces->put($workspace->id, $workspace);
            }
        }

        return $workspaces->values();
    }

    private function list(EnterpriseCustomer $customer): void
    {
        $this->info(sprintf('%s (%s)', $customer->name, $customer->slug));

        $rows = EnterpriseCustomerWorkspace::query()
            ->where('enterprise_customer_id', $customer->id)
            ->whereNull('unlinked_at')
            ->with('workspace:id,name')
            ->orderBy('workspace_id')
            ->get()
            ->map(fn (EnterpriseCustomerWorkspace $link) => [
                $link->workspace_id,
                $link->workspace?->name ?? '(deleted)',
                $link->source,
                optional($link->linked_at)->toDateString(),
            ])
            ->all();
        $this->table(['Workspace', 'Name', 'Linked by', 'Since'], $rows);

        $people = EnterpriseCustomerUser::query()
            ->where('enterprise_customer_id', $customer->id)
            ->with('user:id,email')
            ->orderBy('id')
            ->get()
            ->map(fn (EnterpriseCustomerUser $person) => [
                $person->user?->email ?? '(deleted)',
                $person->role,
                $person->receives_alerts ? 'yes' : 'no',
                $person->receives_reports ? 'yes' : 'no',
            ])
            ->all();
        $this->table(['Person', 'Role', 'Alerts', 'Reports'], $people);
    }

    private function customer(string $value): ?EnterpriseCustomer
    {
        return ctype_digit($value)
            ? EnterpriseCustomer::query()->find((int) $value)
            : EnterpriseCustomer::query()->where('slug', strtolower(trim($value)))->first();
    }

    private static function userByEmail(string $email): ?User
    {
        return User::query()->whereRaw('LOWER(email) = ?', [mb_strtolower(trim($email))])->first();
    }

    /** @param  array<string, mixed>  $meta */
    private function audit(string $action, EnterpriseCustomer $customer, ?User $actor, string $summary, array $meta): void
    {
        AuditLogger::record($action, [
            'category' => AdminAuditLog::CATEGORY_ADMIN,
            'actor' => $actor,
            'target' => $customer,
            'summary' => $summary,
            'meta' => ['customer_id' => $customer->id, 'customer_slug' => $customer->slug, 'source' => 'console'] + $meta,
        ]);
    }
}
