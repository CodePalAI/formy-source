<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class FormSummaryRequest extends FormRequest
{
    private const DEFAULT_TIMEZONE = 'Asia/Jerusalem';

    public function authorize(): bool
    {
        return true; // Authorization handled in controller
    }

    protected function prepareForValidation(): void
    {
        $normalized = [];

        foreach (['date_from', 'date_to'] as $field) {
            $value = $this->input($field);

            if (is_string($value) && preg_match('/^\d{4}-\d{2}-\d{2}/', $value) === 1) {
                $normalized[$field] = substr($value, 0, 10);
            }
        }

        // Browsers report the zone they know, which can be an older alias
        // (Asia/Calcutta, Europe/Kiev). Any zone PHP cannot name falls back to
        // the default rather than failing the whole tab.
        $timezone = $this->input('tz');
        if ($timezone !== null && (! is_string($timezone)
            || ! in_array($timezone, \DateTimeZone::listIdentifiers(\DateTimeZone::ALL_WITH_BC), true))) {
            $normalized['tz'] = null;
        }

        if ($normalized !== []) {
            $this->merge($normalized);
        }
    }

    public function rules(): array
    {
        // Calendar days in the viewer's time zone (`tz`), as the picker shows
        // them; prepareForValidation() keeps the day of a full ISO timestamp.
        $dateFromRules = ['nullable', 'date_format:Y-m-d'];
        $dateToRules = ['nullable', 'date_format:Y-m-d'];

        if ($this->filled('date_to')) {
            $dateFromRules[] = 'before_or_equal:date_to';
        }
        if ($this->filled('date_from')) {
            $dateToRules[] = 'after_or_equal:date_from';
        }

        return [
            'date_from' => $dateFromRules,
            'date_to' => $dateToRules,
            'status' => ['nullable', 'in:all,completed,partial'],
            'offset' => ['nullable', 'integer', 'min:0'],
            'tz' => ['nullable', 'string', 'timezone:all_with_bc'],
        ];
    }

    public function getStatus(): string
    {
        return $this->filled('status') ? (string) $this->input('status') : 'completed';
    }

    public function getDateFrom(): ?string
    {
        return $this->input('date_from');
    }

    public function getDateTo(): ?string
    {
        return $this->input('date_to');
    }

    public function getOffset(): int
    {
        return (int) $this->input('offset', 0);
    }

    public function getTimezone(): string
    {
        return $this->filled('tz') ? (string) $this->input('tz') : self::DEFAULT_TIMEZONE;
    }
}
