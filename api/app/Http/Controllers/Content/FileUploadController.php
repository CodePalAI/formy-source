<?php

namespace App\Http\Controllers\Content;

use App\Exceptions\PlanLimitException;
use App\Http\Controllers\Controller;
use App\Http\Requests\FormUploadRequest;
use App\Service\Plans\RespondentPlanRefusal;
use App\Service\Plans\StorageBlockedNotifier;
use App\Service\Storage\TemporaryUploadService;

class FileUploadController extends Controller
{
    /**
     * Upload file to local temp
     *
     * @return \Illuminate\Http\JsonResponse
     */
    public function upload(FormUploadRequest $request, TemporaryUploadService $uploads)
    {
        $request->validate(['file' => ['required', 'file']]);

        try {
            return response()->json($uploads->store(
                $request->file('file'),
                $request->uploadForm(),
                $request->uploadField(),
            ), 201);
        } catch (PlanLimitException $refusal) {
            return $this->refused($request, $refusal);
        }
    }

    public function complete(FormUploadRequest $request, TemporaryUploadService $uploads)
    {
        $data = $request->validate([
            'uuid' => ['required', 'uuid'],
            'file_name' => ['required', 'string', 'max:255'],
            'upload_token' => ['required', 'string', 'max:4096'],
        ]);

        try {
            return response()->json($uploads->complete(
                $request->uploadForm(),
                $request->uploadField(),
                $data['uuid'],
                $data['file_name'],
                $data['upload_token'],
                $request->uploadSubmission()?->id,
            ), 201);
        } catch (PlanLimitException $refusal) {
            return $this->refused($request, $refusal);
        }
    }

    /**
     * Someone answering the form is told only that it cannot take files right
     * now, and the owner hears that storage refused them. A workspace member
     * editing a saved response is the owner's side and keeps the full
     * plan-limit payload.
     */
    private function refused(FormUploadRequest $request, PlanLimitException $refusal)
    {
        if (! $request->byRespondent()) {
            throw $refusal;
        }

        app(StorageBlockedNotifier::class)->notify($request->uploadForm(), $refusal, RespondentPlanRefusal::UPLOAD);

        return RespondentPlanRefusal::response($refusal, RespondentPlanRefusal::UPLOAD);
    }
}
