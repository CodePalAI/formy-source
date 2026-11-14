<?php

namespace App\Http\Requests;

use App\Service\Forms\ActivationReportWindow;
use Illuminate\Foundation\Http\FormRequest;
use InvalidArgumentException;

class CreatorActivationReportRequest extends FormRequest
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

        return array_fill_keys(['from', 'to', 'as_of'], ['bail', 'required', 'string', 'max:25', $timestamp]);
    }

    public function bounds(): array
    {
        return array_map(
            fn ($field) => ActivationReportWindow::timestamp($this->validated($field)),
            ['from', 'to', 'as_of'],
        );
    }
}
