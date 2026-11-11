<?php

namespace App\Service\Employees;

use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeCaseItem;
use App\Models\Employees\EmployeePortalLink;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Validation\ValidationException;

/**
 * Sending a hire their portal link, reminding them, and asking for a fix.
 * Each send issues a fresh link (a case link revokes the older ones) and
 * returns it, so HR can always copy it even when delivery fails. Events
 * record the channel and the outcome, never the number, address or link.
 */
class EmployeeSending
{
    public const REMIND_COOLDOWN_HOURS = 12;

    public function __construct(
        private PortalLinks $links,
        private EmployeeMessenger $messenger,
        private EmployeeAudit $audit,
    ) {
    }

    /**
     * Sends the invitation (or, with `$reminder`, a reminder).
     *
     * @return array{url: string, expires_at: string, channel: string, delivery: array<string, mixed>}
     */
    public function send(EmployeeCase $case, User $user, string $channel, bool $reminder = false): array
    {
        $missing = EmployeeMessenger::missingContact($case, $channel);
        if ($missing !== null) {
            throw ValidationException::withMessages(['channel' => trans('employees.send.' . $missing)]);
        }

        $issued = $this->links->issue($case, $user, $channel);
        /** @var EmployeePortalLink $link */
        $link = $issued['link'];

        if ($case->sent_at === null) {
            $case->forceFill(['sent_at' => now()])->save();
        }

        $delivery = $this->messenger->deliver($case, $channel, $issued['url'], $reminder ? EmployeeMessenger::PURPOSE_REMINDER : EmployeeMessenger::PURPOSE_INVITE, $link->expires_at);

        // A reminder that did not go out does not start the 12-hour wait.
        if ($reminder && $delivery['status'] !== 'failed') {
            $case->forceFill(['last_reminded_at' => now()])->save();
        }

        $this->audit->record((int) $case->workspace_id, $case, $reminder ? 'case.reminded' : 'case.sent', [
            'channel' => $channel,
            'delivery' => $delivery['status'],
        ] + (isset($delivery['reason_code']) ? ['reason' => $delivery['reason_code']] : []), $user, subjectType: 'link', subjectId: $link->id);

        CaseStatus::refresh($case);

        return self::result($issued['url'], $link, $channel, $delivery);
    }

    /**
     * A reminder: not for a completed file, and not twice in 12 hours unless
     * HR insists (`force`).
     */
    public function remind(EmployeeCase $case, User $user, ?string $channel, bool $force = false): array
    {
        if ($case->status === EmployeeCase::STATUS_COMPLETED) {
            throw ValidationException::withMessages(['channel' => trans('employees.send.completed')]);
        }
        if (! $force && ($hours = $this->cooldownLeft($case)) !== null) {
            throw new HttpResponseException(response()->json([
                'message' => trans('employees.send.too_soon', ['hours' => $hours]),
                'retry_after_hours' => $hours,
            ], 429));
        }

        return $this->send($case, $user, $channel ?: EmployeeMessenger::defaultChannel($case), true);
    }

    /**
     * Reminds many files. Each one is skipped with a reason rather than
     * failing the batch: `archived` (gone, or not in this workspace),
     * `completed`, `recently_reminded`, `no_contact` (copy is not a way to
     * remind many), `no_phone`, `no_email`, or the delivery's failure code.
     *
     * @param list<int> $caseIds
     * @return array{sent: int, skipped: list<array{id: int, reason: string}>, whatsapp_urls?: list<array{id: int, url: string}>}
     */
    public function remindMany(Workspace $workspace, User $user, array $caseIds, ?string $channel, bool $force = false): array
    {
        $cases = EmployeeCase::query()
            ->where('workspace_id', $workspace->id)
            ->whereNull('archived_at')
            ->whereIn('id', $caseIds)
            ->with('workspace')
            ->get()
            ->keyBy('id');

        $sent = 0;
        $skipped = [];
        $whatsapp = [];
        foreach ($caseIds as $id) {
            $case = $cases->get($id);
            $reason = match (true) {
                $case === null => 'archived',
                $case->status === EmployeeCase::STATUS_COMPLETED => 'completed',
                ! $force && $this->cooldownLeft($case) !== null => 'recently_reminded',
                default => null,
            };
            $chosen = $case !== null ? ($channel ?: EmployeeMessenger::defaultChannel($case)) : null;
            if ($reason === null && $chosen === 'copy') {
                $reason = 'no_contact';
            }
            if ($reason === null && ($missing = EmployeeMessenger::missingContact($case, $chosen)) !== null) {
                $reason = $missing;
            }
            if ($reason !== null) {
                $skipped[] = ['id' => (int) $id, 'reason' => $reason];

                continue;
            }

            $result = $this->send($case, $user, $chosen, true);
            if ($result['delivery']['status'] === 'failed') {
                $skipped[] = ['id' => (int) $id, 'reason' => $result['delivery']['reason_code'] ?? 'failed'];

                continue;
            }
            $sent++;
            if (isset($result['delivery']['whatsapp_url'])) {
                $whatsapp[] = ['id' => (int) $id, 'url' => $result['delivery']['whatsapp_url']];
            }
        }

        return ['sent' => $sent, 'skipped' => $skipped] + ($whatsapp !== [] ? ['whatsapp_urls' => $whatsapp] : []);
    }

    /** Stops every link of the file. */
    public function revoke(EmployeeCase $case, User $user): int
    {
        $count = $this->links->revokeAll($case);
        $this->audit->record((int) $case->workspace_id, $case, 'case.links_revoked', ['count' => $count], $user, subjectType: 'case', subjectId: $case->id);

        return $count;
    }

    /**
     * After a rejection: a link to that one item only, delivered on `$notify`
     * (or just returned for `none`/`copy`).
     *
     * @return array{url: string, expires_at: string, delivery: array<string, mixed>}
     */
    public function fixLink(EmployeeCase $case, EmployeeCaseItem $item, User $user, string $notify): array
    {
        $channel = in_array($notify, ['sms', 'email', 'whatsapp', 'copy'], true) ? $notify : null;
        $issued = $this->links->issue($case, $user, $channel, $item);
        $link = $issued['link'];

        $delivery = match (true) {
            $channel === null || $channel === 'copy' => ['status' => 'link'],
            ($missing = EmployeeMessenger::missingContact($case, $channel)) !== null => [
                'status' => 'failed', 'reason' => (string) trans('employees.send.' . $missing), 'reason_code' => $missing,
            ],
            default => $this->messenger->deliver($case, $channel, $issued['url'], EmployeeMessenger::PURPOSE_FIX, $link->expires_at),
        };

        $this->audit->record((int) $case->workspace_id, $case, 'case.sent', [
            'channel' => $channel ?? 'none',
            'scope' => EmployeePortalLink::SCOPE_ITEM,
            'delivery' => $delivery['status'],
        ], $user, subjectType: 'link', subjectId: $link->id);

        return [
            'url' => $issued['url'],
            'expires_at' => CasePresenter::iso($link->expires_at),
            'delivery' => self::publicDelivery($delivery),
        ];
    }

    /** Whole hours until another reminder may go out without `force`, or null. */
    private function cooldownLeft(EmployeeCase $case): ?int
    {
        $last = $case->last_reminded_at;
        if ($last === null) {
            return null;
        }
        $next = $last->copy()->addHours(self::REMIND_COOLDOWN_HOURS);

        return $next->isFuture() ? max(1, (int) ceil(now()->diffInMinutes($next, true) / 60)) : null;
    }

    private static function result(string $url, EmployeePortalLink $link, string $channel, array $delivery): array
    {
        return [
            'url' => $url,
            'expires_at' => CasePresenter::iso($link->expires_at),
            'channel' => $channel,
            'delivery' => self::publicDelivery($delivery),
        ];
    }

    /** `{status, whatsapp_url?, reason?, reason_code?}`. */
    private static function publicDelivery(array $delivery): array
    {
        return array_intersect_key($delivery, array_flip(['status', 'whatsapp_url', 'reason', 'reason_code']));
    }
}
