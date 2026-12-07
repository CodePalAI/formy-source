<?php

namespace App\Exceptions;

use App\Models\BatchFill\BatchFillList;
use App\Models\BatchFill\BatchFillRun;
use Illuminate\Http\JsonResponse;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * A batch fill request refused for a reason the owner can act on, with a
 * stable `code` the tab branches on and the facts it needs to explain it.
 */
final class BatchFillException extends HttpException
{
    /**
     * @param  array<string, mixed>  $details
     */
    public function __construct(
        public readonly string $errorCode,
        int $status,
        private readonly array $details = [],
        ?string $message = null,
    ) {
        parent::__construct($status, $message ?? trans('messages.batch_fill.' . $errorCode));
    }

    /**
     * Someone saved the list after this copy was loaded. Refused rather than
     * merged, and said with who and when, so nobody's edits vanish silently.
     *
     * @param  array{id: int, name: string}|null  $updatedBy
     */
    public static function listConflict(?BatchFillList $current, ?array $updatedBy): self
    {
        return new self('list_conflict', 409, [
            'current_version' => $current?->version ?? 0,
            'updated_at' => $current?->updated_at?->toIso8601String(),
            'updated_by' => $updatedBy,
        ]);
    }

    public static function activeRun(BatchFillRun $run): self
    {
        return new self('active_run', 409, ['run' => $run->uuid]);
    }

    /**
     * @param  list<array{code: string, fields: list<string>}>  $blockers
     */
    public static function ineligible(array $blockers): self
    {
        return new self('ineligible', 422, ['blockers' => $blockers]);
    }

    public function render(): JsonResponse
    {
        return response()->json(array_merge([
            'message' => $this->getMessage(),
            'code' => $this->errorCode,
        ], $this->details), $this->getStatusCode());
    }
}
