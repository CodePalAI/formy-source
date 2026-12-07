<?php

namespace App\Service\Morning\Partner;

use App\Jobs\Morning\DisconnectMorningPartnerUserJob;
use App\Models\Morning\MorningConnection;
use App\Models\User;
use App\Service\Morning\MorningTelemetry;
use App\Service\Morning\MorningTokenProvider;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Disconnects a Morning connection: stops future writes, keeps the history.
 *
 * Locally that is always the same — status `revoked` and a soft delete, so
 * every issuance keeps pointing at a row that explains which business and
 * credential produced it. Whether Formy also asks Morning to remove the
 * connection depends on who else uses it: Morning's removal is per user, and
 * revokes every key of that user for every business connected to Formy. So
 * Morning is asked only when no other live connection, in any workspace,
 * uses the same Morning user in the same environment.
 *
 * The decision locks every candidate row first, in id order, so two
 * workspaces disconnecting the same Morning user at once decide one after the
 * other and exactly one of them asks Morning.
 */
class MorningConnectionDisconnector
{
    public function disconnect(MorningConnection $connection, ?User $actor): string
    {
        [$revoked, $decision] = DB::transaction(function () use ($connection, $actor) {
            $candidateIds = MorningConnection::query()
                ->sharingMorningUser((string) $connection->environment, $connection->morning_user_id, $connection->morning_email)
                ->pluck('id')
                ->push($connection->id)
                ->unique()
                ->sort()
                ->values()
                ->all();

            $locked = MorningConnection::query()
                ->whereIn('id', $candidateIds)
                ->orderBy('id')
                ->lockForUpdate()
                ->get()
                ->keyBy('id');

            /** @var MorningConnection|null $own */
            $own = $locked->get($connection->id);

            if ($own === null) {
                // Disconnected concurrently: nothing left to do.
                return [null, null];
            }

            $othersLive = $locked->except([$own->id])
                ->contains(fn (MorningConnection $other) => $other->status !== MorningConnection::STATUS_REVOKED);

            $decision = match (true) {
                !$own->isPartner() => MorningConnection::PROVIDER_DISCONNECT_NOT_APPLICABLE,
                $othersLive => MorningConnection::PROVIDER_DISCONNECT_KEPT_SHARED,
                default => MorningConnection::PROVIDER_DISCONNECT_PENDING,
            };

            $own->forceFill([
                'status' => MorningConnection::STATUS_REVOKED,
                'provider_disconnect' => $decision,
                'updated_by' => $actor?->id,
            ])->save();
            $own->delete();

            return [$own, $decision];
        });

        if ($revoked === null) {
            return MorningConnection::PROVIDER_DISCONNECT_NOT_APPLICABLE;
        }

        app(MorningTokenProvider::class)->forget($revoked);

        if ($decision === MorningConnection::PROVIDER_DISCONNECT_PENDING) {
            try {
                DisconnectMorningPartnerUserJob::dispatch(
                    (string) $revoked->environment,
                    (string) $revoked->morning_email,
                    $revoked->morning_user_id,
                    (int) $revoked->id,
                );
            } catch (Throwable $e) {
                // The connection is already gone here, which is what the
                // owner asked for. The removal at Morning is retried by the
                // daily reconciliation, which picks up removals left pending.
                app(MorningTelemetry::class)->record(MorningTelemetry::PARTNER_PROVIDER_DISCONNECT_FAILED, [
                    'connection_id' => $revoked->id,
                    'environment' => $revoked->environment,
                    'code' => 'dispatch_failed',
                    'exception' => get_class($e),
                ]);
            }
        }

        app(MorningTelemetry::class)->record(MorningTelemetry::PARTNER_DISCONNECTED, [
            'connection_id' => $revoked->id,
            'workspace_id' => $revoked->workspace_id,
            'environment' => $revoked->environment,
            'provider_disconnect' => $decision,
        ]);

        app(MorningPartnerNotifier::class)->disconnected($revoked, $actor);

        return $decision;
    }
}
