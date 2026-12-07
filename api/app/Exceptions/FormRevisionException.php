<?php

namespace App\Exceptions;

use App\Models\Forms\Form;
use Illuminate\Http\JsonResponse;
use Symfony\Component\HttpKernel\Exception\HttpException;

final class FormRevisionException extends HttpException
{
    public function __construct(
        public readonly string $errorCode,
        int $status,
        private readonly ?Form $current = null,
    ) {
        parent::__construct($status, trans('messages.form.' . $errorCode));
    }

    public function render(): JsonResponse
    {
        $payload = ['message' => $this->getMessage(), 'code' => $this->errorCode];
        if ($this->current !== null) {
            $payload['definition_revision'] = $this->current->definition_revision;
            $payload['etag'] = $this->current->definitionEtag();
        }

        return response()->json($payload, $this->getStatusCode(), $this->current
            ? ['ETag' => $this->current->definitionEtag()]
            : []);
    }
}
