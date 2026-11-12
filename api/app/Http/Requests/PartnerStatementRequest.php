<?php

namespace App\Http\Requests;

use App\Service\Partners\PartnerStatement;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use InvalidArgumentException;

class PartnerStatementRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'month' => ['bail', 'required', 'string', 'size:7', function ($attribute, $value, $fail) {
                try {
                    PartnerStatement::month($value);
                } catch (InvalidArgumentException $exception) {
                    $fail($exception->getMessage());
                }
            }],
            'format' => ['nullable', Rule::in(['json', 'csv'])],
        ];
    }

    public function month(): CarbonImmutable
    {
        return PartnerStatement::month($this->validated('month'));
    }

    public function wantsCsv(): bool
    {
        return $this->validated('format') === 'csv';
    }
}
