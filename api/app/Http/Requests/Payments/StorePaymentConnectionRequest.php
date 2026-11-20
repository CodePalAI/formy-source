<?php

namespace App\Http\Requests\Payments;

use App\Service\Payments\Providers\PaymentProviderRegistry;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * Shape only. Whether the values can be credentials is the provider's call
 * (CardcomProvider::draftFromInput), which answers in plain Hebrew.
 */
class StorePaymentConnectionRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'provider' => ['sometimes', 'string', Rule::in(app(PaymentProviderRegistry::class)->keys())],
            'terminal_number' => ['nullable', 'string', 'max:20'],
            'api_name' => ['nullable', 'string', 'max:200'],
            'label' => ['nullable', 'string', 'max:120'],
        ];
    }

    public function provider(): string
    {
        return (string) ($this->validated('provider') ?? 'cardcom');
    }

    /** @return array<string, string> */
    public function credentials(): array
    {
        return [
            'terminal_number' => (string) ($this->validated('terminal_number') ?? ''),
            'api_name' => (string) ($this->validated('api_name') ?? ''),
        ];
    }
}
