<?php

namespace App\Http\Controllers\Admin\Backoffice;

use App\Http\Controllers\Controller;
use App\Models\Partners\PartnerConnection;
use App\Models\Partners\PartnerEvent;
use App\Models\Partners\PartnerTrial;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class PartnerConnectionController extends Controller
{
    public const PER_PAGE_DEFAULT = 25;
    public const PER_PAGE_MAX = 100;
    private const CACHE_TTL_SECONDS = 300;

    public function __construct()
    {
        $this->middleware(['auth:api', 'admin']);
    }

    public function index(Request $request)
    {
        $request->validate([
            'partner' => ['nullable', Rule::in(['all', ...PartnerConnection::PARTNERS])],
            'status' => ['nullable', Rule::in(['all', PartnerConnection::STATUS_PROVISIONAL, PartnerConnection::STATUS_VERIFIED, PartnerConnection::STATUS_TOKEN_CONNECTED, PartnerConnection::STATUS_DISCONNECTED])],
            'q' => 'nullable|string|max:255',
            'per_page' => 'nullable|integer|min:1|max:' . self::PER_PAGE_MAX,
        ]);

        $partner = (string) $request->input('partner', 'all');
        $status = (string) $request->input('status', 'all');
        $q = trim((string) $request->input('q', ''));

        $query = PartnerConnection::query()
            ->with(['owner:id,name,email', 'workspace:id,name'])
            ->orderByDesc('last_seen_at')
            ->orderByDesc('id');

        if ($partner !== 'all') {
            $query->where('partner', $partner);
        }
        if ($status !== 'all') {
            $query->where('status', $status);
        }
        if ($q !== '') {
            $this->applySearch($query, $q);
        }

        $paginator = $query->paginate((int) $request->input('per_page', self::PER_PAGE_DEFAULT))->withQueryString();

        return response()->json([
            'data' => $paginator->getCollection()->map(fn (PartnerConnection $connection) => $this->row($connection))->values(),
            'links' => [
                'first' => $paginator->url(1),
                'last' => $paginator->url($paginator->lastPage()),
                'prev' => $paginator->previousPageUrl(),
                'next' => $paginator->nextPageUrl(),
            ],
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'from' => $paginator->firstItem(),
                'last_page' => $paginator->lastPage(),
                'path' => $paginator->path(),
                'per_page' => $paginator->perPage(),
                'to' => $paginator->lastItem(),
                'total' => $paginator->total(),
            ],
        ]);
    }

    public function show(PartnerConnection $partnerConnection): JsonResponse
    {
        $partnerConnection->load(['owner:id,name,email', 'workspace:id,name']);

        return response()->json(['data' => [
            ...$this->row($partnerConnection),
            'funnel' => collect(PartnerConnection::FUNNEL)->map(fn ($column, $step) => [
                'step' => $step,
                'column' => $column,
                'at' => $partnerConnection->{$column}?->toIso8601String(),
            ])->values(),
            'last_error' => [
                'at' => $partnerConnection->last_error_at?->toIso8601String(),
                'code' => $partnerConnection->last_error_code,
            ],
            'counts' => $this->counts($partnerConnection),
            'trial' => $this->trial($partnerConnection),
            'background_sync' => $this->credentialStatus($partnerConnection),
        ]]);
    }

    public function funnel(Request $request): JsonResponse
    {
        $request->validate([
            'range' => ['nullable', Rule::in(['7d', '30d', '90d'])],
            'partner' => ['nullable', Rule::in(['all', ...PartnerConnection::PARTNERS])],
            'refresh' => ['nullable', Rule::in(['true', 'false', '1', '0'])],
        ]);

        $range = (string) $request->input('range', '30d');
        $partner = (string) $request->input('partner', 'all');
        $cacheKey = "admin:partner-funnel:v1:{$range}:{$partner}";

        $payload = $request->boolean('refresh')
            ? $this->buildFunnel($range, $partner)
            : Cache::remember($cacheKey, self::CACHE_TTL_SECONDS, fn () => $this->buildFunnel($range, $partner));

        if ($request->boolean('refresh')) {
            Cache::put($cacheKey, $payload, self::CACHE_TTL_SECONDS);
        }

        return response()->json($payload);
    }

    private function buildFunnel(string $range, string $partner): array
    {
        $days = match ($range) {
            '7d' => 7,
            '90d' => 90,
            default => 30,
        };
        $from = now()->subDays($days);
        $base = PartnerConnection::query()->where('first_seen_at', '>=', $from);
        if ($partner !== 'all') {
            $base->where('partner', $partner);
        }

        $previous = null;
        $steps = [];
        foreach (PartnerConnection::FUNNEL as $step => $column) {
            $count = (clone $base)->whereNotNull($column)->count();
            $steps[] = [
                'step' => $step,
                'column' => $column,
                'count' => $count,
                'conversion_from_previous' => $previous === null || $previous === 0 ? null : round($count / $previous, 4),
            ];
            $previous = $count;
        }

        $hours = (clone $base)
            ->whereNotNull('first_seen_at')
            ->whereNotNull('first_write_back_at')
            ->get(['first_seen_at', 'first_write_back_at'])
            ->map(fn (PartnerConnection $connection) => $connection->first_seen_at->diffInMinutes($connection->first_write_back_at) / 60)
            ->sort()
            ->values()
            ->all();

        $preview = PartnerEvent::query()
            ->where('event', PartnerEvent::EVENT_FIRST_PREVIEW)
            ->where('created_at', '>=', $from)
            ->whereNotNull('value_ms');
        if ($partner !== 'all') {
            $preview->where('partner', $partner);
        }
        $previewValues = $preview->pluck('value_ms')->sort()->values()->all();

        return [
            'generated_at' => now()->toIso8601String(),
            'range' => $range,
            'partner' => $partner,
            'period' => ['from' => $from->toIso8601String(), 'to' => now()->toIso8601String()],
            'steps' => $steps,
            'time_to_value_median_hours' => $this->percentile($hours, 0.5),
            'time_to_first_preview_ms' => [
                'p50' => $this->percentile($previewValues, 0.5),
                'p90' => $this->percentile($previewValues, 0.9),
            ],
        ];
    }

    private function percentile(array $values, float $percentile): ?float
    {
        $count = count($values);
        if ($count === 0) {
            return null;
        }
        $index = ($count - 1) * $percentile;
        $lower = (int) floor($index);
        $upper = (int) ceil($index);
        if ($lower === $upper) {
            return round((float) $values[$lower], 2);
        }
        $value = ((float) $values[$lower] * ($upper - $index)) + ((float) $values[$upper] * ($index - $lower));
        return round($value, 2);
    }

    private function applySearch($query, string $q): void
    {
        $operator = $query->getConnection()->getDriverName() === 'pgsql' ? 'ILIKE' : 'LIKE';
        $like = '%' . str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $q) . '%';
        $query->where(function ($inner) use ($operator, $like, $q): void {
            $inner->whereRaw("external_org_name {$operator} ? ESCAPE ?", [$like, '\\'])
                ->orWhereRaw("external_org_id {$operator} ? ESCAPE ?", [$like, '\\'])
                ->orWhereHas('owner', fn ($owner) => $owner->whereRaw("email {$operator} ? ESCAPE ?", [$like, '\\']));
            if (ctype_digit($q)) {
                $inner->orWhereKey((int) $q);
            }
        });
    }

    private function row(PartnerConnection $connection): array
    {
        return [
            'id' => $connection->id,
            'partner' => $connection->partner,
            'status' => $connection->status,
            'external_org_id' => $connection->external_org_id,
            'external_org_name' => $connection->external_org_name,
            'owner' => $connection->owner ? [
                'id' => $connection->owner->id,
                'name' => $connection->owner->name,
                'email' => $connection->owner->email,
            ] : null,
            'workspace' => $connection->workspace ? [
                'id' => $connection->workspace->id,
                'name' => $connection->workspace->name,
            ] : null,
            'installed_by_external_user_id' => $connection->installed_by_external_user_id,
            'installed_by_name' => $connection->installed_by_name,
            'first_seen_at' => $connection->first_seen_at?->toIso8601String(),
            'last_seen_at' => $connection->last_seen_at?->toIso8601String(),
            'last_sync_at' => $connection->last_sync_at?->toIso8601String(),
            'funnel_progress' => [
                'completed' => collect(PartnerConnection::FUNNEL)->filter(fn ($column) => $connection->{$column} !== null)->count(),
                'total' => count(PartnerConnection::FUNNEL),
                'steps' => collect(PartnerConnection::FUNNEL)->map(fn ($column, $step) => [
                    'step' => $step,
                    'done' => $connection->{$column} !== null,
                    'at' => $connection->{$column}?->toIso8601String(),
                ])->values(),
            ],
        ];
    }

    private function counts(PartnerConnection $connection): array
    {
        return [
            'identities' => DB::table('fireberry_identities')
                ->select('status', DB::raw('count(*) as count'))
                ->where('partner_connection_id', $connection->id)
                ->groupBy('status')
                ->pluck('count', 'status'),
            'fill_links' => [
                'sent' => DB::table('fill_links')
                    ->where('partner_connection_id', $connection->id)
                    ->whereNotNull('sent_at')
                    ->count(),
                'completed' => DB::table('fill_links')
                    ->where('partner_connection_id', $connection->id)
                    ->whereNotNull('completed_at')
                    ->count(),
            ],
        ];
    }

    private function trial(PartnerConnection $connection): ?array
    {
        $trial = PartnerTrial::query()->where('partner_connection_id', $connection->id)->latest('id')->first();
        if (! $trial) {
            return null;
        }

        return [
            'started_at' => $trial->started_at?->toIso8601String(),
            'ends_at' => $trial->ends_at?->toIso8601String(),
            'days_left' => $trial->ends_at ? max(0, now()->diffInDays($trial->ends_at, false)) : null,
            'sms_allowance' => $trial->sms_allowance,
            'sms_used' => $trial->sms_used,
        ];
    }

    private function credentialStatus(PartnerConnection $connection): ?array
    {
        $row = DB::table('fireberry_credentials')
            ->where('partner_connection_id', $connection->id)
            ->first(['status', 'verified_at', 'last_used_at', 'last_error_at', 'last_error_code', 'revoked_at']);

        if (! $row) {
            return null;
        }

        return [
            'status' => $row->status,
            'verified_at' => $this->iso($row->verified_at),
            'last_used_at' => $this->iso($row->last_used_at),
            'last_error_at' => $this->iso($row->last_error_at),
            'last_error_code' => $row->last_error_code,
            'revoked_at' => $this->iso($row->revoked_at),
        ];
    }

    private function iso($value): ?string
    {
        return $value ? Carbon::parse($value)->toIso8601String() : null;
    }
}
