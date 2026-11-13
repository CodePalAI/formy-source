<?php

namespace App\Services\BatchFill;

use App\Exceptions\PlanLimitException;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Workspace;
use App\Service\Plans\PlanPolicy;

/**
 * Whether a form can be batch filled, and why not.
 *
 * A batch fill answers the form on the respondents' behalf, so it is only
 * offered where nothing the form asks for has to come from the respondent in
 * person. The owner must never sign for someone; a form that collects a
 * signature or runs a signing round is sent to the people themselves with
 * bulk send instead. The same goes for a payment, an upload the form requires,
 * and a required answer the list has no way to hold.
 */
final class BatchFillEligibility
{
    public const SIGNATURE_FIELD = 'signature_field';
    public const SIGNING_FLOW = 'signing_flow';
    public const PAYMENT_FIELD = 'payment_field';
    public const REQUIRED_UPLOAD = 'required_upload';
    /**
     * "Update the response that matches" would turn a row into an edit of an
     * earlier response, for example last month's receipt for the same
     * apartment, instead of a new one.
     */
    public const RECORD_MATCHING = 'record_matching';
    public const UNSUPPORTED_REQUIRED = 'unsupported_required_field';
    public const NO_FIELDS = 'no_fields';

    /**
     * @return array{eligible: bool, blockers: list<array{code: string, fields: list<string>}>, capacity: array{max: ?int, used: int, remaining: ?int}}
     */
    public function evaluate(Form $form): array
    {
        $blockers = $this->blockers($form);

        return [
            'eligible' => $blockers === [],
            'blockers' => $blockers,
            'capacity' => $this->capacity($form),
        ];
    }

    /**
     * @return list<array{code: string, fields: list<string>}>
     */
    public function blockers(Form $form): array
    {
        $found = [];
        $add = function (string $code, ?array $field = null) use (&$found): void {
            $found[$code] ??= [];
            if ($field !== null) {
                $name = trim((string) ($field['name'] ?? ''));
                if ($name !== '' && !in_array($name, $found[$code], true)) {
                    $found[$code][] = $name;
                }
            }
        };

        foreach (BatchFillFields::all($form) as $field) {
            $type = $field['type'] ?? null;
            if ($type === 'signature') {
                $add(self::SIGNATURE_FIELD, $field);
            } elseif ($type === 'payment') {
                $add(self::PAYMENT_FIELD, $field);
            }
        }

        if ((bool) $form->signing_flow_enabled || $form->signingSteps()->exists()) {
            $add(self::SIGNING_FLOW);
        }

        if (!empty($form->database_fields_update)) {
            $add(self::RECORD_MATCHING);
        }

        $writable = 0;
        foreach (BatchFillFields::topLevel($form) as $field) {
            $type = $field['type'] ?? null;
            if (BatchFillFields::isWritable($field)) {
                $writable++;

                continue;
            }
            if (in_array($type, ['signature', 'payment'], true) || BatchFillFields::isAutomatic($field)) {
                continue;
            }
            if (!$this->requiredUpFront($field)) {
                continue;
            }
            $upload = $type === 'files' || ($type === 'url' && !empty($field['file_upload']));
            $add($upload ? self::REQUIRED_UPLOAD : self::UNSUPPORTED_REQUIRED, $field);
        }

        if ($writable === 0) {
            $add(self::NO_FIELDS);
        }

        $blockers = [];
        foreach ($found as $code => $fields) {
            $blockers[] = ['code' => $code, 'fields' => $fields];
        }

        return $blockers;
    }

    public function isEligible(Form $form): bool
    {
        return $this->blockers($form) === [];
    }

    /**
     * Room left under the form's response cap, counted now rather than read
     * from the model's fifteen-minute cache: a run that trusted a stale count
     * would sail past the cap the owner set.
     *
     * @return array{max: ?int, used: int, remaining: ?int}
     */
    public function capacity(Form $form): array
    {
        $max = $form->max_submissions_count ? (int) $form->max_submissions_count : null;
        $used = $form->submissions()->where('status', FormSubmission::STATUS_COMPLETED)->count();

        return [
            'max' => $max,
            'used' => $used,
            'remaining' => $max === null ? null : max(0, $max - $used),
        ];
    }

    /**
     * The plan and the installation, in that order of explanation: a missing
     * plan feature is an upgrade, a switched-off installation is not.
     */
    public static function assertAvailable(Workspace $workspace): void
    {
        if (!self::deploymentEnabled()) {
            throw new PlanLimitException(
                limitCode: 'batch_fill',
                feature: 'batch_fill',
                targetPlan: null,
                message: trans('messages.batch_fill.unavailable'),
                context: ['reason' => 'feature_unavailable'],
            );
        }

        PlanPolicy::assertCanUseBatchFill($workspace);
    }

    public static function deploymentEnabled(): bool
    {
        return (bool) config('batch_fill.enabled', true);
    }

    /**
     * Required whatever the respondent answers. A field that only becomes
     * required through logic is judged per row by the form's own validation.
     *
     * @param  array<string, mixed>  $field
     */
    private function requiredUpFront(array $field): bool
    {
        return !empty($field['required']) && empty($field['hidden']);
    }
}
