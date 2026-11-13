<?php

namespace App\Service\Fireberry;

use App\Models\Fireberry\FireberryCredential;
use App\Models\Fireberry\FireberryIdentity;
use App\Models\Fireberry\FireberryReturn;
use App\Models\Fireberry\FireberryTemplate;
use App\Models\Forms\FillLink;
use App\Models\Partners\PartnerConnection;
use Illuminate\Support\Carbon;
use App\Service\Fireberry\Billing\FireberryEntitlement;

/**
 * The connection-wide state every component starts from: who is connected,
 * the workspace, the templates per object, background sync health, the plan
 * and trial, and the Formy page's setup checklist.
 */
class FireberryStateBuilder
{
    public function __construct(private readonly FireberryEntitlement $entitlement)
    {
    }

    /**
     * What Formy did for this organization in the trial (or the last 30
     * days): the numbers the day-10 and day-13 recap shows.
     *
     * @return array{since: string, sent: int, completed: int, written: int}
     */
    private function usage(PartnerConnection $connection, array $entitlement): array
    {
        $started = $entitlement['trial']['started_at'] ?? null;
        $since = $started ? Carbon::parse($started) : now()->subDays(30);
        $links = FillLink::query()
            ->where('partner_connection_id', $connection->id)
            ->where('workspace_id', $connection->workspace_id ?? 0)
            ->where('external_partner', PartnerConnection::PARTNER_FIREBERRY)
            ->where('is_test', false)
            ->where('created_at', '>=', $since);

        return [
            'since' => $since->toIso8601String(),
            'sent' => (clone $links)->whereNotNull('sent_at')->count(),
            'completed' => (clone $links)->whereNotNull('completed_at')->count(),
            'written' => FireberryReturn::query()->visibleTo($connection)
                ->whereNotNull('applied_at')->where('created_at', '>=', $since)->count(),
        ];
    }

    public function build(PartnerConnection $connection, FireberryIdentity $identity): array
    {
        $connection->loadMissing('workspace', 'owner');
        $credential = FireberryCredential::query()->where('partner_connection_id', $connection->id)->first();
        $templates = FireberryTemplate::query()
            ->with('form:id,title,slug,workspace_id,deleted_at')
            ->usableBy($connection)
            ->orderBy('object_type')->orderBy('position')
            ->get()
            ->filter(fn (FireberryTemplate $template) => $template->form !== null);
        $openReturns = FireberryReturn::query()->visibleTo($connection)
            ->whereIn('status', [FireberryReturn::STATUS_PENDING, FireberryReturn::STATUS_NEEDS_APPROVAL, FireberryReturn::STATUS_PARTIALLY_APPLIED])
            ->count();
        $pendingMembers = $identity->canManage()
            ? FireberryIdentity::query()->where('partner_connection_id', $connection->id)->where('status', FireberryIdentity::STATUS_PENDING)->count()
            : 0;
        $sync = [
            'connected' => $credential?->isUsable() ?? false,
            'status' => $credential?->status ?? 'none',
            'owner_name' => $credential?->owner_name,
            'verified_at' => $credential?->verified_at?->toIso8601String(),
            'last_used_at' => $credential?->last_used_at?->toIso8601String(),
            'last_error_code' => $credential?->last_error_code,
            'last_error_at' => $credential?->last_error_at?->toIso8601String(),
        ];

        $entitlement = $this->entitlement->summary($connection);

        return [
            'connection' => [
                'id' => (int) $connection->id,
                'status' => (string) $connection->status,
                'org_id' => (string) $connection->external_org_id,
                'workspace' => $connection->workspace === null ? null : [
                    'id' => (int) $connection->workspace->id,
                    'name' => (string) $connection->workspace->name,
                ],
                'owner_name' => $connection->owner?->name ?? $connection->installed_by_name,
                'verified_at' => $connection->verified_at?->toIso8601String(),
            ],
            'entitlement' => $entitlement,
            'usage' => $this->usage($connection, $entitlement),
            'background_sync' => $sync,
            'templates' => $templates->map(fn (FireberryTemplate $template) => [
                'id' => (int) $template->id,
                'object_type' => (int) $template->object_type,
                'starter_key' => (string) $template->starter_key,
                'title' => (string) $template->form->title,
                'enabled' => (bool) $template->enabled,
                'mapping_health' => (string) $template->mapping_health,
                'last_used_at' => $template->last_used_at?->toIso8601String(),
            ])->values(),
            'counts' => [
                'open_returns' => $openReturns,
                'pending_members' => $pendingMembers,
            ],
            'checklist' => [
                'account' => true,
                'templates' => $templates->where('enabled', true)->count(),
                'first_send' => $connection->first_send_at !== null,
                'first_write_back' => $connection->first_write_back_at !== null,
                'background_sync' => $sync['connected'],
            ],
        ];
    }
}
