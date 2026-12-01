<?php

namespace App\Service\Employees;

use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeCaseItem;
use App\Models\Employees\EmployeeEvent;
use App\Models\Employees\EmployeePortalLink;
use App\Models\Employees\EmployeeSettings;
use App\Models\User;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;

/**
 * A hire's personal link: 48 random alphanumerics (about 285 bits), stored
 * only as a hash, expiring, scoped to one case or to one item of it.
 *
 * Issuing a case link revokes the case's earlier case links, so only the
 * newest message works. An item link (a fix request) leaves them alone.
 */
class PortalLinks
{
    public const TOKEN_LENGTH = 48;

    /** @return array{token: string, url: string, link: EmployeePortalLink} */
    public function issue(EmployeeCase $case, ?User $by, ?string $channel = null, ?EmployeeCaseItem $item = null): array
    {
        $token = Str::random(self::TOKEN_LENGTH);
        $days = max(1, (int) (EmployeeSettings::forWorkspace($case->workspace_id)->link_ttl_days ?: config('employees.portal.link_ttl_days', 30)));

        if ($item === null) {
            $case->links()
                ->where('scope', EmployeePortalLink::SCOPE_CASE)
                ->whereNull('revoked_at')
                ->update(['revoked_at' => now()]);
        }

        $link = $case->links()->create([
            'token_hash' => EmployeePortalLink::hashToken($token),
            'scope' => $item === null ? EmployeePortalLink::SCOPE_CASE : EmployeePortalLink::SCOPE_ITEM,
            'item_id' => $item?->id,
            'channel' => $channel,
            'expires_at' => now()->addDays($days),
            'created_by' => $by?->id,
        ]);

        return ['token' => $token, 'url' => self::url($token), 'link' => $link];
    }

    public static function url(string $token): string
    {
        return front_url('/k/' . $token);
    }

    /**
     * The usable link a token names, or null: unknown, revoked, expired, an
     * archived case, or a workspace that no longer has the product.
     */
    public function resolve(string $token): ?EmployeePortalLink
    {
        if (! preg_match('/^[A-Za-z0-9]{' . self::TOKEN_LENGTH . '}$/', $token)) {
            return null;
        }

        $link = EmployeePortalLink::query()
            ->with(['case.workspace'])
            ->where('token_hash', EmployeePortalLink::hashToken($token))
            ->first();

        if ($link === null || ! $link->isUsable() || $link->case === null || $link->case->archived_at !== null) {
            return null;
        }

        $workspace = $link->case->workspace;
        if ($workspace === null || ! app(EmployeesAccess::class)->workspaceEnabled($workspace)) {
            return null;
        }

        return $link;
    }

    public function revokeAll(EmployeeCase $case): int
    {
        return $case->links()->whereNull('revoked_at')->update(['revoked_at' => now()]);
    }

    /**
     * The link a portal request carries, opened: resolved, or a 404 JSON
     * `{message: 'not_found'}` that says nothing about why. A miss counts
     * against the caller's small per-IP miss budget, so guessing tokens stays
     * pointless. A hit is the hire's activity: it stamps the link and the
     * case, and the first one marks the file opened (`portal.opened`, once).
     */
    public function open(string $token, ?Request $request = null): EmployeePortalLink
    {
        $request ??= request();
        $missKey = 'employees.portal.miss:' . hash('sha256', (string) $request?->ip());
        $budget = max(1, (int) config('employees.portal.misses_per_minute', 10));

        if (RateLimiter::tooManyAttempts($missKey, $budget)) {
            throw new HttpResponseException(response()->json(['message' => trans('employees.portal.too_many')], 429));
        }

        $link = $this->resolve($token);
        if ($link === null) {
            RateLimiter::hit($missKey, 60);
            $this->recordStaleAttempt($token, $request);

            throw new HttpResponseException(response()->json(['message' => 'not_found'], 404));
        }

        $this->touch($link, $request);

        return $link;
    }

    /**
     * One item of the link's case: 404 when it belongs to another case, 403
     * when the link is a fix request for a different item.
     */
    public function item(EmployeePortalLink $link, string|int $itemId): EmployeeCaseItem
    {
        $id = (string) $itemId;
        $item = $id !== '' && ctype_digit($id) && strlen($id) <= 18
            ? EmployeeCaseItem::query()->where('case_id', $link->case_id)->with('documentType')->find((int) $id)
            : null;

        if ($item === null) {
            throw new HttpResponseException(response()->json(['message' => 'not_found'], 404));
        }
        if ($link->scope === EmployeePortalLink::SCOPE_ITEM && (int) $link->item_id !== (int) $item->id) {
            throw new HttpResponseException(response()->json(['message' => trans('employees.portal.out_of_scope')], 403));
        }

        $item->setRelation('case', $link->case);

        return $item;
    }

    private function touch(EmployeePortalLink $link, ?Request $request): void
    {
        $now = now();
        EmployeePortalLink::query()->whereKey($link->id)->update([
            'last_used_at' => $now,
            'use_count' => DB::raw('use_count + 1'),
        ]);
        $link->forceFill(['last_used_at' => $now, 'use_count' => $link->use_count + 1])->syncOriginal();

        $case = $link->case;
        $firstOpen = EmployeeCase::query()->whereKey($case->id)->whereNull('first_opened_at')->update(['first_opened_at' => $now]) > 0;
        EmployeeCase::query()->whereKey($case->id)->update(['last_hire_activity_at' => $now]);
        $case->forceFill(['last_hire_activity_at' => $now] + ($firstOpen ? ['first_opened_at' => $now] : []))->syncOriginal();

        if ($firstOpen) {
            app(EmployeeAudit::class)->record($case->workspace_id, $case, 'portal.opened', [
                'scope' => $link->scope,
                'channel' => $link->channel,
            ], null, EmployeeEvent::ACTOR_HIRE, 'link', $link->id, $request);
            CaseStatus::refresh($case);
        }
    }

    /** An old link someone still opens: noted once an hour, so HR can send a fresh one. */
    private function recordStaleAttempt(string $token, ?Request $request): void
    {
        if (! preg_match('/^[A-Za-z0-9]{' . self::TOKEN_LENGTH . '}$/', $token)) {
            return;
        }

        $link = EmployeePortalLink::query()->with('case')->where('token_hash', EmployeePortalLink::hashToken($token))->first();
        if ($link === null || $link->case === null || $link->isUsable() || ! Cache::add('employees.portal.stale:' . $link->id, 1, 3600)) {
            return;
        }

        app(EmployeeAudit::class)->record($link->case->workspace_id, $link->case, 'link.expired_attempt', [
            'scope' => $link->scope,
            'revoked' => $link->revoked_at !== null,
        ], null, EmployeeEvent::ACTOR_HIRE, 'link', $link->id, $request);
    }
}
