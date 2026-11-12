<?php

namespace App\Service\Enterprise;

use App\Models\Enterprise\EnterpriseCustomer;
use App\Models\Enterprise\EnterpriseCustomerWorkspace;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Validation\ValidationException;

/**
 * Which workspaces belong to an enterprise customer.
 *
 * A link lives on the customer, not on a contract, so a renewal carries every
 * workspace over. A workspace belongs to at most one customer at a time; the
 * check runs inside the entitlement change, which locks the workspace, so two
 * staff linking the same workspace at once cannot both win.
 */
final class EnterpriseLinks
{
    public function __construct(
        private readonly EnterpriseEntitlementWriter $writer,
        private readonly EnterpriseContracts $contracts,
    ) {}

    /** @return list<int> */
    public function liveWorkspaceIds(EnterpriseCustomer|int $customer): array
    {
        $customerId = $customer instanceof EnterpriseCustomer ? (int) $customer->getKey() : $customer;

        return EnterpriseCustomerWorkspace::query()
            ->where('enterprise_customer_id', $customerId)
            ->whereNull('unlinked_at')
            ->orderBy('workspace_id')
            ->pluck('workspace_id')
            ->map(fn ($id) => (int) $id)
            ->all();
    }

    /**
     * @throws ValidationException when the workspace already belongs to another customer
     */
    public function link(EnterpriseCustomer $customer, Workspace $workspace, ?User $by, string $source = EnterpriseCustomerWorkspace::SOURCE_ADMIN): EnterpriseCustomerWorkspace
    {
        return $this->writer->change([(int) $workspace->id], function () use ($customer, $workspace, $by, $source): EnterpriseCustomerWorkspace {
            $live = EnterpriseCustomerWorkspace::query()
                ->where('workspace_id', $workspace->id)
                ->whereNull('unlinked_at')
                ->lockForUpdate()
                ->first();

            if ($live !== null) {
                if ((int) $live->enterprise_customer_id === (int) $customer->id) {
                    return $live;
                }

                throw ValidationException::withMessages([
                    'workspace_id' => __('enterprise.errors.workspace_linked_elsewhere'),
                ]);
            }

            return EnterpriseCustomerWorkspace::query()->create([
                'enterprise_customer_id' => $customer->id,
                'workspace_id' => $workspace->id,
                'linked_at' => now(),
                'linked_by_id' => $by?->id,
                'source' => $source,
            ]);
        });
    }

    public function unlink(EnterpriseCustomerWorkspace $link, ?User $by): EnterpriseCustomerWorkspace
    {
        return $this->writer->change([(int) $link->workspace_id], function () use ($link, $by): EnterpriseCustomerWorkspace {
            /** @var EnterpriseCustomerWorkspace $locked */
            $locked = EnterpriseCustomerWorkspace::query()->lockForUpdate()->findOrFail($link->id);
            if ($locked->unlinked_at === null) {
                $locked->forceFill([
                    'unlinked_at' => now(),
                    'unlinked_by_id' => $by?->id,
                ])->save();
            }

            return $locked;
        });
    }

    /**
     * A workspace an organisation's admin just created joins the
     * organisation's contract, when the contract says new workspaces do.
     * Never fails the creation itself.
     */
    public function autoLink(Workspace $workspace, User $creator): ?EnterpriseCustomerWorkspace
    {
        $candidates = $this->contracts->autoLinkCustomersFor($creator);
        if (count($candidates) !== 1) {
            // None, or more than one organisation: staff link it by hand.
            return null;
        }

        try {
            return $this->link($candidates[0]['customer'], $workspace, $creator, EnterpriseCustomerWorkspace::SOURCE_AUTO);
        } catch (\Throwable $exception) {
            report($exception);

            return null;
        }
    }
}
