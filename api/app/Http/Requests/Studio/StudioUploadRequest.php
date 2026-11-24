<?php

namespace App\Http\Requests\Studio;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Up to twenty files per request; the client sends a large library as a
 * sequence of these. Only the batch shape is validated here: each file's
 * size and format are judged on its own in `StudioUploader`, so one bad file
 * is reported by name instead of refusing the other nineteen.
 */
class StudioUploadRequest extends FormRequest
{
    public function rules(): array
    {
        $max = (int) config('studio.upload.max_files', 20);

        return [
            'files' => ['required', 'array', 'min:1', 'max:' . $max],
            'files.*' => ['required', 'file'],
            'folder' => ['nullable', 'string', 'max:500'],
            // The relative path of each file inside a dropped folder, by index.
            'paths' => ['nullable', 'array', 'max:' . $max],
            'paths.*' => ['nullable', 'string', 'max:1000'],
        ];
    }

    public function messages(): array
    {
        return [
            'files.required' => trans('studio.upload.no_files'),
            'files.max' => trans('studio.upload.too_many', ['count' => (int) config('studio.upload.max_files', 20)]),
        ];
    }

    /**
     * The folder for the file at this index: the relative folder it was
     * dropped from (`paths[i]`), else the batch's `folder`. A path that still
     * ends with the file's own name is reduced to its folder.
     */
    public function folderFor(int $index, string $fileName): ?string
    {
        $path = $this->input('paths.' . $index);

        if (is_string($path) && trim($path) !== '') {
            $path = trim(str_replace('\\', '/', $path), '/');

            if ($fileName !== '' && ($path === $fileName || str_ends_with($path, '/' . $fileName))) {
                $path = str_contains($path, '/') ? dirname($path) : '';
            }

            if ($path !== '' && $path !== '.') {
                return $path;
            }
        }

        $folder = $this->input('folder');

        return is_string($folder) && trim($folder) !== '' ? $folder : null;
    }
}
