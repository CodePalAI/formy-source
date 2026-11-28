<?php

namespace App\Http\Requests\Concerns;

use App\Service\AI\DocumentText\DocumentTextExtractors;
use Illuminate\Http\UploadedFile;

/**
 * The rules that decide whether a file is a form we can read.
 *
 * Shared between the single upload and the archive import so the two cannot
 * drift: a format the importer accepts but the single upload refuses — or the
 * reverse — is a bug reported as "it worked yesterday".
 */
trait ValidatesFormDocuments
{
    /**
     * @param  int  $maxKilobytes
     * @return list<mixed>
     */
    protected function documentFileRules(mixed $file, int $maxKilobytes): array
    {
        $base = [
            'required',
            'file',
            'max:' . $maxKilobytes,
        ];

        $extension = strtolower((string) ($file instanceof UploadedFile
            ? $file->getClientOriginalExtension()
            : ''));

        // Formats read as text (Word, spreadsheets, presentations, text files)
        // are proven by opening them, not by their mime type: an OOXML file is
        // a ZIP that `finfo` on an older host reports as `application/zip`, a
        // CSV arrives as anything from `text/plain` to `application/vnd.ms-excel`,
        // and a legacy .doc shares its container with other Office files. What
        // passes here is a file the reader can actually open.
        if (DocumentTextExtractors::acceptsExtension($extension)) {
            $base[] = function (string $attribute, $value, \Closure $fail) {
                if (! $value instanceof UploadedFile) {
                    $fail(trans('validation.ai_document_mimes'));

                    return;
                }

                $name = $value->getClientOriginalName();

                if (DocumentTextExtractors::isStructurallyValid($value->getPathname(), $name)) {
                    return;
                }

                if (str_ends_with(strtolower($name), '.docx')) {
                    $fail(trans('validation.ai_document_docx_unreadable'));

                    return;
                }

                if (str_ends_with(strtolower($name), '.doc')) {
                    $fail(trans('validation.ai_document_doc_unreadable'));

                    return;
                }

                $fail(trans('validation.ai_document_unreadable'));
            };

            return $base;
        }

        $base[] = 'mimes:jpeg,jpg,png,webp,gif,heic,heif,pdf';

        return $base;
    }
}
