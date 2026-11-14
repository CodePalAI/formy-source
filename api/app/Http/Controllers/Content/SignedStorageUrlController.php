<?php

namespace App\Http\Controllers\Content;

use App\Exceptions\PlanLimitException;
use App\Http\Controllers\Controller;
use App\Http\Requests\FormUploadRequest;
use App\Service\Plans\RespondentPlanRefusal;
use App\Service\Plans\StorageBlockedNotifier;
use App\Service\Storage\FileUploadPathService;
use App\Service\Storage\TemporaryUploadService;
use Aws\S3\PostObjectV4;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use InvalidArgumentException;

class SignedStorageUrlController extends Controller
{
    /**
     * Create a size-bounded POST policy for a direct-to-S3 upload.
     *
     * Formy runs on ECS with an IAM task role, so AWS credentials are resolved
     * through the SDK's default provider chain — there are no static
     * AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY environment variables. The
     * upstream Vapor controller hard-requires those env vars and builds its own
     * S3 client from them, which only holds on a Laravel Vapor (Lambda)
     * deployment. We presign with the application's configured `s3` disk client
     * instead, exactly like every other S3 operation in the app.
     *
     * @return \Illuminate\Http\JsonResponse
     */
    public function store(FormUploadRequest $request, TemporaryUploadService $uploads)
    {
        abort_unless(TemporaryUploadService::usesDirectUploads(), 404);

        $bucket = config('filesystems.disks.s3.bucket');
        $data = $request->validate([
            'file_name' => ['required', 'string', 'max:255'],
            'file_size' => ['required', 'integer', 'min:1'],
            'content_type' => ['nullable', 'string', 'max:255'],
            'bucket' => ['nullable', 'string', Rule::in([$bucket])],
            'visibility' => ['nullable', 'string', Rule::in(['private'])],
        ]);
        $form = $request->uploadForm();
        $field = $request->uploadField();
        try {
            $uploads->assertSizeAndQuota((int) $data['file_size'], $form, $field);
        } catch (PlanLimitException $refusal) {
            // Someone answering the form learns only that it cannot take files
            // now, and the owner hears that storage refused them; a member
            // editing a saved response keeps the plan details.
            if (! $request->byRespondent()) {
                throw $refusal;
            }

            app(StorageBlockedNotifier::class)->notify($form, $refusal, RespondentPlanRefusal::UPLOAD);

            return RespondentPlanRefusal::response($refusal, RespondentPlanRefusal::UPLOAD);
        }

        $this->ensureStorageIsConfigured($bucket);
        $client = $this->storageClient();
        $uuid = (string) Str::uuid();
        $key = FileUploadPathService::getPendingFileUploadPath($uuid, $form, $field['id'] ?? null);
        $expiresAfter = config('vapor.signed_storage_url_expires_after', 5);

        // The previous host-only PUT signature did not bound the body size.
        // S3 enforces the POST policy's exact range even if the browser lies.
        $inputs = [
            'key' => $key,
            'Content-Type' => $data['content_type'] ?? 'application/octet-stream',
            'success_action_status' => '204',
        ];
        $post = new PostObjectV4(
            $client,
            $bucket,
            $inputs,
            [
                ['bucket' => $bucket],
                ['key' => $key],
                ['Content-Type' => $inputs['Content-Type']],
                ['success_action_status' => '204'],
                ['content-length-range', (int) $data['file_size'], (int) $data['file_size']],
            ],
            sprintf('+%s minutes', $expiresAfter)
        );

        return response()->json([
            'uuid' => $uuid,
            'bucket' => $bucket,
            'key' => $key,
            'url' => $post->getFormAttributes()['action'],
            'method' => 'POST',
            'inputs' => $post->getFormInputs(),
            'headers' => [],
            'upload_token' => $uploads->token($uuid, $data['file_name'], (int) $data['file_size'], $form, $field, $request->uploadSubmission()?->id),
        ], 201);
    }

    /**
     * Get the S3 client used to presign uploads.
     *
     * Returns the application's configured `s3` disk client so credentials
     * resolve through the standard AWS provider chain (the IAM task role in
     * production) rather than the env-var-only client the upstream Vapor
     * controller constructs.
     *
     * @return \Aws\S3\S3Client
     */
    protected function storageClient()
    {
        return Storage::disk('s3')->getClient();
    }

    /**
     * Ensure the S3 disk is configured well enough to issue a signed URL.
     *
     * Replaces the upstream env-var check (which demanded static
     * AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY that do not exist under an IAM
     * role) with a check of the values actually required to presign a request.
     *
     * @param  string|null  $bucket
     * @return void
     */
    protected function ensureStorageIsConfigured($bucket): void
    {
        $missing = [];

        if (empty($bucket)) {
            $missing[] = 'bucket';
        }

        if (empty(config('filesystems.disks.s3.region'))) {
            $missing[] = 'region';
        }

        if (! empty($missing)) {
            throw new InvalidArgumentException(
                'Unable to issue signed URL. The S3 filesystem disk is not configured: missing '.implode(', ', $missing).'.'
            );
        }
    }
}
