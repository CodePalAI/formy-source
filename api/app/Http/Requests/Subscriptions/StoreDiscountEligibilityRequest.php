<?php

namespace App\Http\Requests\Subscriptions;

use App\Http\Controllers\SubscriptionController;
use App\Models\Billing\DiscountEligibilityRequest;
use App\Service\Billing\DiscountEligibility;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * A nonprofit's or student's request for the discount, with its proof.
 *
 * The registration number arrives the way people type it ("58-0123456",
 * "580 123 456") and is reduced to its digits before it is checked. The file
 * rule here reads the extension; {@see \App\Service\Billing\DiscountProofStore}
 * sniffs the contents before anything is stored.
 */
class StoreDiscountEligibilityRequest extends FormRequest
{
    /** Where in the app the request was made; anything else is dropped. */
    public const SOURCE_SURFACES = [
        'pricing_page',
        'checkout',
        'subscription_modal',
        'billing_settings',
        'discount_request_page',
    ];

    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        $number = $this->input('registration_number');
        $organization = $this->input('organization_name');
        $note = $this->input('note');

        $this->merge([
            'registration_number' => is_string($number) && trim($number) !== ''
                ? preg_replace('/[\s\-\x{2010}-\x{2015}\x{05BE}]+/u', '', $number)
                : null,
            'organization_name' => is_string($organization) ? trim($organization) : $organization,
            'note' => is_string($note) && trim($note) !== '' ? trim($note) : null,
            'source_surface' => in_array($this->input('source_surface'), self::SOURCE_SURFACES, true)
                ? $this->input('source_surface')
                : null,
        ]);
    }

    public function rules(): array
    {
        return [
            'type' => ['required', 'string', Rule::in(DiscountEligibilityRequest::TYPES)],
            'organization_name' => ['required', 'string', 'min:2', 'max:191'],
            'registration_number' => [
                'nullable',
                Rule::requiredIf(fn () => $this->input('type') === DiscountEligibilityRequest::TYPE_NONPROFIT),
                'string',
                'regex:/^\d{9}$/D',
            ],
            'note' => ['nullable', 'string', 'max:1000'],
            'proof' => [
                'required',
                'file',
                'max:' . DiscountEligibility::maxProofKilobytes(),
                'mimes:pdf,jpg,jpeg,png,webp,heic,heif',
            ],
            'plan_family' => ['nullable', 'string', Rule::in(SubscriptionController::PLAN_FAMILIES)],
            'plan_interval' => ['nullable', 'string', Rule::in(SubscriptionController::SUBSCRIPTION_PLANS)],
            'source_surface' => ['nullable', 'string'],
        ];
    }

    public function messages(): array
    {
        return [
            'registration_number.regex' => trans('messages.discount_request.validation.registration_number'),
            'proof.max' => trans('messages.discount_request.validation.proof_max', [
                'size' => (int) round(DiscountEligibility::maxProofKilobytes() / 1024),
            ]),
            'proof.mimes' => trans('messages.discount_request.validation.proof_type'),
        ];
    }

    public function attributes(): array
    {
        $attributes = trans('messages.discount_request.attributes');

        return is_array($attributes) ? $attributes : [];
    }

    /**
     * @return array{type: string, organization_name: string, registration_number: ?string, note: ?string, plan_family: ?string, plan_interval: ?string, source_surface: ?string}
     */
    public function payload(): array
    {
        $validated = $this->validated();

        return [
            'type' => $validated['type'],
            'organization_name' => $validated['organization_name'],
            'registration_number' => $validated['registration_number'] ?? null,
            'note' => $validated['note'] ?? null,
            'plan_family' => $validated['plan_family'] ?? null,
            'plan_interval' => $validated['plan_interval'] ?? null,
            'source_surface' => $validated['source_surface'] ?? null,
        ];
    }
}
