<?php

namespace App\Http\Requests;

use App\Service\Forms\ActivationReportWindow;
use App\Service\Forms\SignupRefFunnelReport;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use InvalidArgumentException;

class SignupRefFunnelReportRequest extends FormRequest
{
    public function rules(): array
    {
        $timestamp = function ($attribute, $value, $fail) {
            try {
                ActivationReportWindow::timestamp($value);
            } catch (InvalidArgumentException $exception) {
                $fail($exception->getMessage());
            }
        };
        $prefix = function ($attribute, $value, $fail) {
            try {
                SignupRefFunnelReport::prefix($value);
            } catch (InvalidArgumentException $exception) {
                $fail($exception->getMessage());
            }
        };
        $bound = ['bail', 'string', 'max:25', $timestamp];

        return [
            'mode' => ['bail', 'required', Rule::in(['range', 'compare'])],
            'as_of' => ['bail', 'required', ...$bound],
            'from' => ['bail', 'required_if:mode,range', 'prohibited_if:mode,compare', ...$bound],
            'to' => ['bail', 'required_if:mode,range', 'prohibited_if:mode,compare', ...$bound],
            'split_at' => ['bail', 'required_if:mode,compare', 'prohibited_if:mode,range', ...$bound],
            'window_days' => [
                'bail', 'required_if:mode,compare', 'prohibited_if:mode,range',
                'integer', 'between:1,'.SignupRefFunnelReport::MAX_WINDOW_DAYS,
            ],
            'ref_prefix' => ['bail', 'nullable', 'string', 'max:96', $prefix],
        ];
    }

    public function mode(): string
    {
        return $this->validated('mode');
    }

    public function prefix(): ?string
    {
        return $this->validated('ref_prefix');
    }

    public function asOf(): \Carbon\CarbonImmutable
    {
        return ActivationReportWindow::timestamp($this->validated('as_of'));
    }

    public function timestamp(string $field): \Carbon\CarbonImmutable
    {
        return ActivationReportWindow::timestamp($this->validated($field));
    }
}
