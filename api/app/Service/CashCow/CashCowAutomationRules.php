<?php

namespace App\Service\CashCow;

use App\Models\CashCow\CashCowAutomation;
use App\Models\CashCow\CashCowStore;
use App\Models\Forms\Form;
use App\Models\Workspace;
use App\Service\Plans\PlanPolicy;
use Illuminate\Validation\ValidationException;

/**
 * What the settings page sends for an after-purchase rule, rebuilt into the
 * stored shape — or refused with a sentence the merchant can act on.
 */
final class CashCowAutomationRules
{
    public const DELAYS = [0, 60, 1440];

    /**
     * @param  array<string,mixed>  $input
     * @return array{mode:string,statuses:list<int>,product_filter:?array,field_map:array,send_sms:bool,delay_minutes:int}
     *
     * @throws ValidationException
     */
    public static function normalize(array $input, Form $form, CashCowStore $store, Workspace $workspace): array
    {
        $mode = ($input['mode'] ?? CashCowAutomation::MODE_FILL) === CashCowAutomation::MODE_SIGN
            ? CashCowAutomation::MODE_SIGN
            : CashCowAutomation::MODE_FILL;

        $statuses = array_values(array_unique(array_filter(
            array_map('intval', (array) ($input['statuses'] ?? [])),
            fn (int $status) => in_array($status, CashCowOrderData::SENDABLE_STATUSES, true),
        )));

        if ($statuses === []) {
            throw ValidationException::withMessages(['statuses' => trans('messages.cashcow.automations.statuses_required')]);
        }

        $sendSms = (bool) ($input['send_sms'] ?? false);

        if ($sendSms && $mode !== CashCowAutomation::MODE_FILL) {
            $sendSms = false;
        }

        if ($sendSms && ! PlanPolicy::workspaceHasFeature($workspace, 'phone_delivery')) {
            throw ValidationException::withMessages(['send_sms' => trans('messages.cashcow.automations.sms_plan')]);
        }

        if ($sendSms && empty($store->sms_attestation)) {
            throw ValidationException::withMessages(['send_sms' => trans('messages.cashcow.automations.sms_attestation_required')]);
        }

        $delay = (int) ($input['delay_minutes'] ?? 0);

        return [
            'mode' => $mode,
            'statuses' => $statuses,
            'product_filter' => self::productFilter((array) ($input['product_filter'] ?? [])),
            'field_map' => self::fieldMap((array) ($input['field_map'] ?? []), $form),
            'send_sms' => $sendSms,
            'delay_minutes' => in_array($delay, self::DELAYS, true) ? $delay : 0,
        ];
    }

    /** @return array{ids:list<string>,names:list<string>}|null */
    private static function productFilter(array $filter): ?array
    {
        $ids = [];
        foreach ((array) ($filter['ids'] ?? []) as $id) {
            if ((is_int($id) || is_string($id)) && preg_match('/^\d{1,12}$/', (string) $id) === 1) {
                $ids[] = (string) $id;
            }
        }

        $names = [];
        foreach ((array) ($filter['names'] ?? []) as $name) {
            if (is_string($name) && trim($name) !== '') {
                $names[] = mb_substr(trim(strip_tags($name)), 0, 190);
            }
        }

        $ids = array_values(array_unique(array_slice($ids, 0, 200)));
        $names = array_values(array_unique(array_slice($names, 0, 200)));

        return $ids === [] && $names === [] ? null : ['ids' => $ids, 'names' => $names];
    }

    /** @return array<string,string> order datum key => prefillable field id */
    private static function fieldMap(array $map, Form $form): array
    {
        $prefillable = [];
        foreach (CashCowFormFields::answerable($form) as $field) {
            if ($field['prefillable']) {
                $prefillable[$field['id']] = true;
            }
        }

        $clean = [];
        foreach ($map as $key => $fieldId) {
            if (is_string($key) && isset(CashCowOrderData::KEYS[$key]) && is_string($fieldId) && isset($prefillable[$fieldId])) {
                $clean[$key] = $fieldId;
            }
        }

        return $clean;
    }
}
