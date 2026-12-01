<?php

namespace App\Http\Requests\Review;

use Illuminate\Foundation\Http\FormRequest;

/**
 * One drop of proposals: up to `review.limits.max_files_per_upload` files.
 * Only the batch shape is validated here; each file's size and format are
 * judged on its own in ReviewUploader, so one bad file is reported by name
 * instead of refusing the rest.
 */
class ReviewUploadRequest extends FormRequest
{
    public function rules(): array
    {
        $max = (int) config('review.limits.max_files_per_upload', 40);

        return [
            'files' => ['required', 'array', 'min:1', 'max:' . $max],
            'files.*' => ['required', 'file'],
        ];
    }

    public function messages(): array
    {
        return [
            'files.required' => trans('review.upload.no_files'),
            'files.max' => trans('review.upload.too_many', ['count' => (int) config('review.limits.max_files_per_upload', 40)]),
        ];
    }
}
