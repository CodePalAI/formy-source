<?php

namespace App\Service\Morning\Partner;

use App\Models\Integration\FormIntegration;
use App\Models\Morning\MorningConnection;
use App\Models\Morning\MorningDocumentIssuance;
use App\Models\Workspace;
use App\Service\Morning\MorningAvailability;
use App\Service\Morning\MorningTelemetry;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Which forms issue through a connection, and moving them to another one.
 *
 * Moving is how a reconnect finishes. Morning sends no business id, so Formy
 * cannot prove a new key belongs to the same business as the old one; it
 * creates a new connection instead of swapping keys in place, and the owner
 * moves their forms across explicitly, after seeing both connections'
 * business details side by side. The moved forms keep issuing — the
 * confirmation is the check.
 */
class MorningConnectionForms
{
    /**
     * @return Collection<int, FormIntegration>
     */
    public function integrationsUsing(MorningConnection $connection, bool $includeTrashed = false): Collection
    {
        $query = FormIntegration::query()
            ->where('integration_id', MorningAvailability::INTEGRATION_ID)
            ->whereHas('form', function ($query) use ($connection, $includeTrashed) {
                if ($includeTrashed) {
                    $query->withTrashed();
                }
                $query->where('workspace_id', $connection->workspace_id);
            })
            ->with(['form' => fn ($query) => $query->withTrashed()->select(['id', 'title', 'workspace_id', 'deleted_at'])]);

        if ($includeTrashed) {
            $query->withTrashed();
        }

        return $query->get()
            ->filter(fn (FormIntegration $integration) => (int) data_get($integration->data, 'connection_id') === (int) $connection->id)
            ->values();
    }

    /**
     * Forms per connection id, for the settings list: live forms, or with
     * `$includeTrashed` also forms in the trash, which a restore brings back
     * pointing at the same connection.
     *
     * @return array<int, int>
     */
    public function countsFor(Workspace $workspace, bool $includeTrashed = false): array
    {
        $counts = [];

        FormIntegration::query()
            ->when($includeTrashed, fn ($query) => $query->withTrashed())
            ->where('integration_id', MorningAvailability::INTEGRATION_ID)
            ->whereHas('form', function ($query) use ($workspace, $includeTrashed) {
                if ($includeTrashed) {
                    $query->withTrashed();
                }
                $query->where('workspace_id', $workspace->id);
            })
            ->get(['id', 'data'])
            ->each(function (FormIntegration $integration) use (&$counts) {
                $id = (int) data_get($integration->data, 'connection_id');
                if ($id > 0) {
                    $counts[$id] = ($counts[$id] ?? 0) + 1;
                }
            });

        return $counts;
    }

    /**
     * What disconnecting would affect. Deliberately silent about whether the
     * same Morning account is connected anywhere else in Formy.
     *
     * @return array{forms: list<array{id: int|null, title: string|null, active: bool}>, forms_count: int, active_forms_count: int, uncertain_count: int}
     */
    public function impact(MorningConnection $connection): array
    {
        $integrations = $this->integrationsUsing($connection);

        return [
            'forms' => $integrations->map(fn (FormIntegration $integration) => [
                'id' => $integration->form?->id,
                'title' => $integration->form?->title,
                'active' => $integration->status === FormIntegration::STATUS_ACTIVE,
            ])->values()->all(),
            'forms_count' => $integrations->count(),
            'active_forms_count' => $integrations->where('status', FormIntegration::STATUS_ACTIVE)->count(),
            'uncertain_count' => MorningDocumentIssuance::query()
                ->where('morning_connection_id', $connection->id)
                ->where('state', MorningDocumentIssuance::STATE_UNCERTAIN)
                ->count(),
        ];
    }

    /**
     * Point every form that issues through `$from` at `$to`, trashed forms
     * included, so a restored form does not come back pointing at a
     * connection that no longer works.
     */
    public function move(MorningConnection $from, MorningConnection $to): int
    {
        $moved = DB::transaction(function () use ($from, $to) {
            $count = 0;

            foreach ($this->integrationsUsing($from, includeTrashed: true) as $integration) {
                $data = json_decode((string) json_encode($integration->data), true) ?: [];
                $data['connection_id'] = $to->id;
                $integration->data = $data;
                $integration->save();
                $count++;
            }

            return $count;
        });

        app(MorningTelemetry::class)->record(MorningTelemetry::PARTNER_FORMS_MOVED, [
            'workspace_id' => $from->workspace_id,
            'from_connection_id' => $from->id,
            'to_connection_id' => $to->id,
            'count' => $moved,
        ]);

        return $moved;
    }
}
