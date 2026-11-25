<?php

namespace App\Http\Controllers\Forms\Integration;

use App\Http\Controllers\Controller;
use App\Http\Resources\FormResource;
use App\Models\Forms\Form;
use App\Service\Forms\EmailFieldSubmissionCopyService;
use App\Service\Forms\FormRevision;
use Illuminate\Http\Request;

class EmailFieldSubmissionCopyController extends Controller
{
    public function __construct(
        private readonly EmailFieldSubmissionCopyService $submissionCopyService
    ) {
        $this->middleware('auth');
    }

    public function show(Form $form, string $fieldId)
    {
        $this->authorizeActions($form);

        return $this->success([
            'submission_copy' => $this->submissionCopyService->status($form, $fieldId),
            'definition_revision' => $form->definition_revision,
            'etag' => $form->definitionEtag(),
        ])->header('ETag', $form->definitionEtag());
    }

    public function update(Request $request, Form $form, string $fieldId)
    {
        $this->authorizeActions($form);
        $expected = FormRevision::fromRequest($request, $form);
        $validated = $request->validate([
            'enabled' => ['required_without:paused', 'boolean'],
            'paused' => ['required_without:enabled', 'boolean'],
            'integration_id' => ['nullable', 'integer'],
        ]);

        if (array_key_exists('paused', $validated) && $validated['paused'] !== null) {
            $paused = (bool) $validated['paused'];
            $status = $this->submissionCopyService->setPaused($request->user(), $form, $expected, $fieldId, $paused);

            return $this->success([
                'message' => trans($paused
                    ? 'messages.submission_copy.paused'
                    : 'messages.submission_copy.resumed'),
                'submission_copy' => $status,
                'form' => FormResource::make($form),
            ])->header('ETag', $form->definitionEtag());
        }

        $enabled = (bool) $validated['enabled'];
        $status = $this->submissionCopyService->configure(
            $request->user(),
            $form,
            $expected,
            $fieldId,
            $enabled,
            $enabled && isset($validated['integration_id'])
                ? (int) $validated['integration_id']
                : null
        );

        return $this->success([
            'message' => trans($enabled
                ? 'messages.submission_copy.enabled'
                : 'messages.submission_copy.disabled'),
            'submission_copy' => $status,
            'form' => FormResource::make($form),
        ])->header('ETag', $form->definitionEtag());
    }

    private function authorizeActions(Form $form): void
    {
        $this->authorize('update', $form);
        $this->authorize('manageIntegrations', $form);
    }
}
