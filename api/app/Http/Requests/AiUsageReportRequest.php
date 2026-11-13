<?php

namespace App\Http\Requests;

use App\Service\AI\Usage\AiUsageReport;
use App\Service\Forms\ActivationReportWindow;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use InvalidArgumentException;

class AiUsageReportRequest extends FormRequest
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

        return [
            'from' => ['bail', 'required', 'string', 'max:25', $timestamp],
            'to' => ['bail', 'required', 'string', 'max:25', $timestamp],
            'group_by' => ['nullable', 'string', Rule::in(AiUsageReport::GROUPS)],
            'guest' => ['nullable', 'string', Rule::in(AiUsageReport::GUEST_FILTERS)],
        ];
    }

    /**
     * @return array{0: CarbonImmutable, 1: CarbonImmutable}
     */
    public function window(): array
    {
        return [
            ActivationReportWindow::timestamp($this->validated('from')),
            ActivationReportWindow::timestamp($this->validated('to')),
        ];
    }

    public function groupBy(): string
    {
        return (string) ($this->validated('group_by') ?? 'operation');
    }

    public function guestFilter(): string
    {
        return (string) ($this->validated('guest') ?? 'all');
    }
}
