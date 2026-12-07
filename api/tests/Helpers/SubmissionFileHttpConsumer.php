<?php

namespace Tests\Helpers;

use App\Http\Controllers\Content\FileUploadController;
use App\Http\Requests\FormUploadRequest;
use App\Service\Forms\Submissions\Files\PublicSubmissionFileAuthority;
use App\Service\Forms\Submissions\Files\SubmissionFileSource;
use App\Service\Forms\Submissions\Files\SubmissionFileStaging;
use App\Service\Forms\Submissions\Files\SubmissionFileTarget;
use App\Service\Storage\TemporaryUploadService;
use Closure;

/** Test-only consumer on the real scoped upload route, middleware and FormRequest. */
final class SubmissionFileHttpConsumer extends FileUploadController
{
    public ?Closure $beforePrepare = null;
    public ?PublicSubmissionFileAuthority $authority = null;
    public ?SubmissionFileTarget $target = null;

    public function upload(FormUploadRequest $request, TemporaryUploadService $uploads)
    {
        $request->validate(['file' => ['required', 'file']]);
        $this->authority = PublicSubmissionFileAuthority::fromRequest(app('request'));
        $this->target = SubmissionFileTarget::publicAnswer($this->authority);
        if ($this->beforePrepare !== null) {
            ($this->beforePrepare)($this->target);
        }
        $staging = app(SubmissionFileStaging::class);
        $prepared = $staging->prepare(
            $this->target->field($request->input('field_id')),
            SubmissionFileSource::upload($request->file('file')),
        );
        $row = SubmissionFiles::adopt($staging, $this->target, [$prepared]);

        return response()->json([
            'id' => $row->public_id, 'submission_revision' => $row->submission_revision,
            'file_id' => $prepared->id,
        ], 201);
    }
}
