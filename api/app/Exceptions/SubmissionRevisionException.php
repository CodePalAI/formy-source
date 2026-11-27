<?php

namespace App\Exceptions;

use Illuminate\Http\JsonResponse;
use Symfony\Component\HttpKernel\Exception\HttpException;

final class SubmissionRevisionException extends HttpException
{
    public function __construct(public readonly string $errorCode, int $status)
    {
        parent::__construct($status, trans('messages.form_submission.'.$errorCode));
    }

    public function render(): JsonResponse
    {
        return response()->json([
            'message' => $this->getMessage(),
            'code' => $this->errorCode,
        ], $this->getStatusCode());
    }
}
