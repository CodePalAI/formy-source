<?php

namespace App\Service\Forms\Submissions\Files;

use App\Http\Middleware\Form\ProtectedForm;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Service\Forms\Submissions\SubmissionRevision;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;
use JsonException;
use JsonSerializable;
use LogicException;
use WeakReference;

/** An active HTTP ceremony, not a durable bearer or an owner substitute. */
final readonly class PublicSubmissionFileAuthority implements JsonSerializable
{
    private function __construct(
        private WeakReference $request,
        private string $requestDigest,
        private string $nonce,
        public int $workspaceId,
        public int $formId,
        public int $formRevision,
        public ?int $submissionId,
        public ?int $submissionRevision,
        private ?string $publicId,
    ) {
    }

    public static function fromRequest(Request $request): self
    {
        $form = $request->route('form');
        if (!app()->bound('request') || app('request') !== $request || !$request->isMethod('POST')
            || !$request->routeIs('forms.answer', 'forms.upload-file')
            || !$form instanceof Form || !$form->exists) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
        }
        $formRevision = SubmissionRevision::formFromRequest($request);
        $publicId = $request->input('submission_hash') ?? $request->input('submission_id');
        if ($request->input('submission_hash') !== null && $request->input('submission_id') !== null
            && $request->input('submission_hash') !== $request->input('submission_id')) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
        }
        $row = null;
        $revision = null;
        if ($publicId !== null) {
            if (!is_string($publicId) || !Str::isUuid($publicId)) {
                throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
            }
            $row = $form->submissions()->where('public_id', $publicId)->first()
                ?? throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
            $revision = SubmissionRevision::fromPublicRequest($request, $form, $row);
        } elseif ($request->input('expected_submission_revision') !== null || $request->header('If-Match') !== null) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
        }

        return new self(
            WeakReference::create($request),
            self::digest($request),
            (string) Str::uuid(),
            $form->workspace_id,
            $form->id,
            $formRevision,
            $row?->id,
            $revision,
            $publicId,
        );
    }

    public function assertCurrent(): Request
    {
        $request = $this->request->get();
        if (!$request instanceof Request || !app()->bound('request') || app('request') !== $request
            || !hash_equals($this->requestDigest, self::digest($request))) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
        }

        return $request;
    }

    public function authorize(Form $form, ?FormSubmission $row): void
    {
        $request = $this->assertCurrent();
        if ($form->id !== $this->formId || $form->workspace_id !== $this->workspaceId
            || ($row?->id) !== $this->submissionId || ($row?->public_id) !== $this->publicId) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
        }
        Gate::forUser(null)->authorize('answer', $form);
        // The public branch never borrows a logged-in owner's password bypass.
        abort_if(ProtectedForm::isProtected($request, $form), 403);
        if ($row !== null) {
            $editable = $form->editable_submissions && $form->hasFeature('editable_submissions');
            $partial = $row->status === FormSubmission::STATUS_PARTIAL
                && $form->enable_partial_submissions && $form->hasFeature('partial_submissions');
            abort_unless($editable || $partial, 403);
            abort_if($row->hasActiveSigningFlow() || $row->isLockedForOwnerEdits(), 423);
        }
        if ($request->boolean('is_partial')) {
            abort_unless($form->enable_partial_submissions && $form->hasFeature('partial_submissions'), 403);
        }
    }

    public function answers(): array
    {
        $request = $this->assertCurrent();
        $answers = $request->routeIs('forms.upload-file') ? $request->input('answers', []) : $request->input();
        if (is_string($answers)) {
            try {
                $answers = json_decode($answers, true, 32, JSON_THROW_ON_ERROR);
            } catch (JsonException) {
                throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
            }
        }
        if (!is_array($answers)) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
        }

        return $answers;
    }

    public function binding(): string
    {
        $this->assertCurrent();

        return hash('sha256', $this->nonce.':'.$this->requestDigest);
    }

    public function __serialize(): array
    {
        throw new LogicException('Public file authority cannot leave its HTTP request.');
    }

    public function __debugInfo(): array
    {
        return ['kind' => 'http_scoped_public_file_authority'];
    }

    public function jsonSerialize(): never
    {
        throw new LogicException('Public file authority cannot leave its HTTP request.');
    }

    private static function digest(Request $request): string
    {
        try {
            return hash('sha256', json_encode([
                $request->method(), $request->route()?->getName(),
                $request->route('form') instanceof Form ? $request->route('form')->id : null,
                $request->input(), $request->header('If-Match'),
                $request->header(ProtectedForm::PASSWORD_HEADER_NAME),
            ], JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION, 32));
        } catch (JsonException) {
            throw new SubmissionFileException(SubmissionFileFailure::InvalidIntent);
        }
    }
}
