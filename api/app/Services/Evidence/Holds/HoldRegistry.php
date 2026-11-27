<?php

namespace App\Services\Evidence\Holds;

use App\Events\Evidence\EvidenceOperationalAlert;
use App\Models\Evidence\EvidenceHold;
use App\Models\Evidence\EvidenceRequest;
use App\Services\Evidence\Plane\EvidencePlane;
use App\Services\Evidence\Retention\EvidenceDeletion;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Str;
use InvalidArgumentException;

class HoldRegistry
{
    public function __construct(private EvidencePlane $plane, private EvidenceDeletion $deletions)
    {
    }

    public function place(array $scope, string $reasonCode, ?string $note, array $actor): EvidenceHold
    {
        $this->validateScope($scope);
        $this->validateReason($reasonCode);

        return DB::transaction(function () use ($scope, $reasonCode, $note, $actor): EvidenceHold {
            // Same lock order as deletion: workspace row first, then request row when a request scope exists.
            $this->deletions->lockScope((string) $scope['type'], (string) $scope['ref']);
            $holdId = $this->uuid();
            $response = $this->plane->placeHold($holdId, $scope, $reasonCode, $actor);

            return EvidenceHold::query()->create([
                'id' => $holdId,
                'scope_type' => $scope['type'],
                'scope_ref' => (string) $scope['ref'],
                'reason_code' => $reasonCode,
                'note' => $note,
                'placed_by' => $actor,
                'placed_at' => $this->parseTime($response['placed_at'] ?? null) ?? now(),
            ]);
        });
    }

    public function activeFor(EvidenceRequest $request): Collection
    {
        return EvidenceHold::query()
            ->whereNull('released_at')
            ->where(function ($query) use ($request) {
                $query->where(function ($inner) use ($request) {
                    $inner->where('scope_type', 'request')->where('scope_ref', (string) $request->id);
                })->orWhere(function ($inner) use ($request) {
                    $inner->where('scope_type', 'workspace')->where('scope_ref', (string) $request->workspace_id);
                });
            })
            ->orderBy('placed_at')
            ->get();
    }

    public function isHeld(EvidenceRequest $request): bool
    {
        return $this->activeFor($request)->isNotEmpty();
    }

    /**
     * Mirrors the plane's holds into evidence_holds; the plane is the source of truth.
     * Since the G09 review (F1) only the owner's operator session can release a hold, on
     * the plane, so a release reaches the app here, and the deletions that hold kept
     * waiting go out then.
     */
    public function sync(): int
    {
        $seen = [];
        $count = 0;
        foreach ((array) $this->plane->holds() as $row) {
            $hold = is_array($row) ? $this->fromPlane($row) : null;
            if ($hold === null) {
                continue;
            }

            $seen[] = $hold['id'];
            $this->mirror($hold);
            $count++;
        }

        $localActive = EvidenceHold::query()->whereNull('released_at')->pluck('id')->all();
        $missing = array_values(array_diff($localActive, $seen));
        if ($missing !== []) {
            Event::dispatch(new EvidenceOperationalAlert('hold_mirror_mismatch', ['hold_ids' => $missing]));
        }

        return $count;
    }

    /**
     * The plane lists a hold flat (id, scope_type, scope_ref) with its actors as JSON
     * strings; the fake plane nests the scope and keeps actors as arrays.
     */
    private function fromPlane(array $row): ?array
    {
        $id = (string) ($row['id'] ?? $row['hold_id'] ?? '');
        $scope = is_array($row['scope'] ?? null)
            ? $row['scope']
            : ['type' => $row['scope_type'] ?? null, 'ref' => $row['scope_ref'] ?? null];
        if (! Str::isUuid($id) || ! isset($scope['type'], $scope['ref'])) {
            return null;
        }

        $this->validateScope($scope);
        $reason = (string) ($row['reason_code'] ?? 'other');
        $this->validateReason($reason);
        $changeRef = $row['release_change_ref'] ?? $row['release_change_id'] ?? null;

        return [
            'id' => $id,
            'scope_type' => (string) $scope['type'],
            'scope_ref' => (string) $scope['ref'],
            'reason_code' => $reason,
            'placed_by' => $this->actorFrom($row['placed_by'] ?? null),
            'placed_at' => $this->parseTime($row['placed_at'] ?? null),
            'released_at' => $this->parseTime($row['released_at'] ?? null),
            'released_by' => $this->actorFrom($row['released_by'] ?? null),
            // release_change_id is a uuid column; the operator script sends a UUID.
            'release_change_id' => is_string($changeRef) && Str::isUuid($changeRef) ? strtolower($changeRef) : null,
        ];
    }

    private function mirror(array $hold): void
    {
        DB::transaction(function () use ($hold): void {
            // Same lock order as place() and deletion: workspace, request, then the hold.
            $this->deletions->lockScope($hold['scope_type'], $hold['scope_ref']);
            $local = EvidenceHold::query()->whereKey($hold['id'])->lockForUpdate()->first();
            $wasActive = $local === null || $local->released_at === null;
            $attributes = collect($hold)->except('id')->all();
            $attributes['placed_by'] ??= $local?->placed_by;
            $attributes['placed_at'] ??= $local?->placed_at ?? now();

            if ($local === null) {
                // A hold placed outside the console has no note; a console note is never overwritten.
                $local = EvidenceHold::query()->create(['id' => $hold['id'], 'note' => null] + $attributes);
            } else {
                $local->forceFill($attributes)->save();
            }

            if ($wasActive && $local->released_at !== null) {
                $this->deletions->enqueuePendingForReleasedHold($local);
            }
        });
    }

    private function actorFrom(mixed $value): ?array
    {
        if (is_string($value) && $value !== '') {
            $value = json_decode($value, true);
        }

        return is_array($value) ? $value : null;
    }

    private function validateScope(array $scope): void
    {
        if (! in_array($scope['type'] ?? null, ['request', 'workspace'], true) || blank($scope['ref'] ?? null)) {
            throw new InvalidArgumentException('Invalid evidence hold scope.');
        }
    }

    private function validateReason(string $reasonCode): void
    {
        if (! in_array($reasonCode, EvidenceHold::REASON_CODES, true)) {
            throw new InvalidArgumentException('Invalid evidence hold reason.');
        }
    }

    private function parseTime(mixed $value): mixed
    {
        return is_string($value) && $value !== '' ? \Carbon\CarbonImmutable::parse($value) : null;
    }

    private function uuid(): string
    {
        return (string) (method_exists(Str::class, 'uuid7') ? Str::uuid7() : Str::uuid());
    }
}
