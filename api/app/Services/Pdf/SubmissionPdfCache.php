<?php

declare(strict_types=1);

namespace App\Services\Pdf;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Service\Forms\FormRevision;
use App\Service\Forms\Submissions\SubmissionRevision;
use App\Service\Forms\Submissions\SubmissionSemanticState;
use App\Service\Forms\Submissions\SubmissionTargetLock;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use LogicException;
use RuntimeException;

final class SubmissionPdfCache
{
    public function store(Form $form, FormSubmission $submission, string $bytes): string
    {
        if (!str_starts_with($bytes, '%PDF-') || SubmissionSemanticState::changed($submission)) {
            throw new LogicException('A PDF cache write requires an unmodified rendered source and PDF bytes.');
        }

        return DB::transaction(function () use ($form, $submission, $bytes) {
            $locked = SubmissionTargetLock::forId($submission->id);
            if ($locked === null || (int) $locked->form_id !== (int) $form->id
                || (int) $locked->form->workspace_id !== (int) $form->workspace_id) {
                throw new RuntimeException('The rendered PDF source no longer exists in its workspace.');
            }
            FormRevision::check($locked->form, FormRevision::parse($form->definition_revision));
            SubmissionRevision::check($locked, SubmissionRevision::parse($submission->submission_revision));
            $path = SubmissionPdfPathResolver::pathFor($locked->form, $locked);
            $disk = (string) config('pdf.disk', config('filesystems.default'));
            if (!Storage::disk($disk)->put($path, $bytes, ['visibility' => 'private'])) {
                throw new RuntimeException('Cannot persist the rendered PDF.');
            }
            $locked->pdf_path = $path;
            $locked->save();
            $submission->setRawAttributes($locked->getAttributes(), true);

            return $path;
        });
    }
}
