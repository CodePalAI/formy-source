<?php

namespace App\Http\Requests;

use App\Service\Forms\CreatorReturnReportWindow;
use Illuminate\Foundation\Http\FormRequest;
use InvalidArgumentException;

class CreatorReturnReportRequest extends FormRequest
{
    public function rules(): array
    {
        $timestamp = function ($attribute, $value, $fail) {
            try {
                CreatorReturnReportWindow::timestamp($value);
            } catch (InvalidArgumentException $exception) {
                $fail($exception->getMessage());
            }
        };

        return array_fill_keys(['from', 'to', 'as_of', 'history_from'], ['bail', 'required', 'string', 'max:25', $timestamp]);
    }

    public function bounds(): array
    {
        return array_map(
            fn ($field) => CreatorReturnReportWindow::timestamp($this->validated($field)),
            ['from', 'to', 'as_of', 'history_from'],
        );
    }
}
