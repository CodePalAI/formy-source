<?php

namespace App\Services\BatchFill;

use App\Integrations\Handlers\EmailIntegration;
use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Service\Enterprise\EnterpriseMessagingQuota;
use App\Service\Plans\PlanPolicy;
use App\Services\Messaging\WorkspaceInviteCap;
use Illuminate\Support\Collection;

/**
 * What a run will set off, counted before it starts: every kind of message
 * with how many will go out, and every other thing each response triggers.
 *
 * The owner confirms against these numbers, so they are computed from the
 * form's live integrations and the run's actual answers, with the same
 * classifier the delivery uses to hold back what they switch off.
 */
final class BatchFillConsequences
{
    /** @var Collection<int, FormIntegration> */
    private Collection $integrations;

    public function __construct(private readonly Form $form)
    {
        $this->integrations = $form->integrations()
            ->where('status', FormIntegration::STATUS_ACTIVE)
            ->orderBy('id')
            ->get();
    }

    /**
     * @param  list<array{answers: array<string, mixed>}>  $rows
     * @param  array<string, bool>  $switches  message kind => sent
     * @return array<string, mixed>
     */
    public function describe(array $rows, array $switches): array
    {
        $count = count($rows);
        $owner = ['count' => 0, 'integrations' => []];
        $copies = ['count' => 0, 'rows_without_address' => 0, 'integrations' => []];
        $sms = ['count' => 0, 'integrations' => [], 'respondent_mode' => false];
        $others = [];
        $morning = null;

        foreach ($this->integrations as $integration) {
            $kind = BatchFillMessageKinds::kindOf($integration);
            $data = (array) ($integration->data ?? []);

            if ($kind === BatchFillMessageKinds::OWNER_EMAIL) {
                $owner['count'] += $count;
                $owner['integrations'][] = [
                    'id' => $integration->id,
                    'recipients' => EmailIntegration::plainRecipientTokens((string) ($data['send_to'] ?? ''))->count(),
                ];

                continue;
            }

            if ($kind === BatchFillMessageKinds::RESPONDENT_COPY) {
                $fieldIds = BatchFillMessageKinds::mentionedFieldIds($integration);
                $addressed = 0;
                foreach ($rows as $row) {
                    if ($this->addresses($fieldIds, $row['answers'])) {
                        $addressed++;
                    }
                }
                $copies['count'] += $addressed;
                $copies['rows_without_address'] = max($copies['rows_without_address'], $count - $addressed);
                $copies['integrations'][] = [
                    'id' => $integration->id,
                    'field_ids' => $fieldIds,
                    'count' => $addressed,
                    'fixed_recipients' => EmailIntegration::plainRecipientTokens((string) ($data['send_to'] ?? ''))->count(),
                ];

                continue;
            }

            if ($kind === BatchFillMessageKinds::SMS) {
                // An SMS addressed to the respondent's own number needs their
                // own consent, which a batch fill cannot give for them, so
                // those messages are not sent and are not counted.
                if (($data['recipient_mode'] ?? null) === 'respondent') {
                    $sms['respondent_mode'] = true;

                    continue;
                }
                $recipients = count(array_filter((array) ($data['recipients'] ?? []), 'is_string'));
                $sms['count'] += $count * $recipients;
                $sms['integrations'][] = ['id' => $integration->id, 'recipients' => $recipients];

                continue;
            }

            if ($integration->integration_id === 'morning') {
                $morning ??= ['count' => 0, 'document_types' => []];
                $morning['count'] += $count;
                if (is_numeric($data['document_type'] ?? null)) {
                    $morning['document_types'][] = (int) $data['document_type'];
                }

                continue;
            }

            $others[] = [
                'id' => $integration->id,
                'integration_id' => $integration->integration_id,
            ];
        }

        if ($morning !== null) {
            $morning['document_types'] = array_values(array_unique($morning['document_types']));
        }

        $workspace = $this->form->workspace;
        if ($workspace !== null) {
            $messaging = app(EnterpriseMessagingQuota::class);
            $contract = $messaging->contractFor($workspace);
            if ($contract !== null) {
                // The contract's yearly pool, shared by all its workspaces.
                $sms['credits_remaining'] = $messaging->snapshot($contract)['remaining'];
            } else {
                $allowance = PlanPolicy::messagingCreditsAllowance($workspace);
                $sms['credits_remaining'] = $allowance === null
                    ? null
                    : max(0, $allowance - PlanPolicy::messagingCreditsUsed($workspace));
            }
            $sms['available'] = PlanPolicy::workspaceHasFeature($workspace, 'phone_delivery');
        }
        $sms['insufficient'] = ($sms['credits_remaining'] ?? null) !== null
            && ($switches[BatchFillMessageKinds::SMS] ?? true)
            && $sms['count'] > $sms['credits_remaining'];

        $copies['invite_cap'] = $this->inviteCapForecast($rows, $switches);

        return [
            'messages' => [
                BatchFillMessageKinds::OWNER_EMAIL => $owner,
                BatchFillMessageKinds::RESPONDENT_COPY => $copies,
                BatchFillMessageKinds::SMS => $sms,
            ],
            'morning' => $morning,
            'integrations' => $others,
        ];
    }

    /**
     * How many hourly outbound slots one row's copies take: one per copy
     * integration that has an address to send it to. Mail to an address the
     * owner typed is mail to someone who never asked us for anything, so it
     * draws on the same allowance as an invitation.
     *
     * @param  array<string, mixed>  $answers
     */
    public function copySlots(array $answers): int
    {
        $slots = 0;
        foreach ($this->integrations as $integration) {
            if (BatchFillMessageKinds::kindOf($integration) !== BatchFillMessageKinds::RESPONDENT_COPY) {
                continue;
            }
            if ($this->addresses(BatchFillMessageKinds::mentionedFieldIds($integration), $answers)) {
                $slots++;
            }
        }

        return $slots;
    }

    /**
     * @param  list<array{answers: array<string, mixed>}>  $rows
     * @param  array<string, bool>  $switches
     * @return array{remaining: ?int, pauses_after: ?int}
     */
    private function inviteCapForecast(array $rows, array $switches): array
    {
        $remaining = WorkspaceInviteCap::make()->remaining($this->form->workspace_id);
        if ($remaining === PHP_INT_MAX) {
            return ['remaining' => null, 'pauses_after' => null];
        }
        if (!($switches[BatchFillMessageKinds::RESPONDENT_COPY] ?? true)) {
            return ['remaining' => $remaining, 'pauses_after' => null];
        }

        $used = 0;
        foreach (array_values($rows) as $index => $row) {
            $used += $this->copySlots($row['answers']);
            if ($used > $remaining) {
                return ['remaining' => $remaining, 'pauses_after' => $index];
            }
        }

        return ['remaining' => $remaining, 'pauses_after' => null];
    }

    /**
     * @param  list<string>  $fieldIds
     * @param  array<string, mixed>  $answers
     */
    private function addresses(array $fieldIds, array $answers): bool
    {
        foreach ($fieldIds as $id) {
            $value = $answers[$id] ?? null;
            if (is_string($value) && trim($value) !== '') {
                return true;
            }
        }

        return false;
    }
}
