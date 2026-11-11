<?php

namespace App\Service\Mcp\Operations;

use App\Service\Mcp\Schemas\ContractLimits;
use App\Service\Mcp\Schemas\JsonValue;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Support\Facades\Crypt;
use JsonException;
use stdClass;

final readonly class OperationPayloads
{
    public function canonical(mixed $value, int $maxBytes): string
    {
        return JsonValue::canonical($value, new ContractLimits(bytes: $maxBytes, stringBytes: min(16384, $maxBytes)));
    }

    public function seal(mixed $value, int $maxBytes): string
    {
        return Crypt::encryptString($this->canonical($value, $maxBytes));
    }

    public function open(?string $ciphertext, int $maxBytes): stdClass
    {
        if ($ciphertext === null) {
            throw new OperationException(OperationFailure::ResultExpired);
        }
        try {
            $json = Crypt::decryptString($ciphertext);
            if (strlen($json) > $maxBytes) {
                throw new OperationException(OperationFailure::PayloadUnavailable);
            }
            $value = json_decode($json, false, 64, JSON_THROW_ON_ERROR);
        } catch (DecryptException|JsonException) {
            throw new OperationException(OperationFailure::PayloadUnavailable);
        }
        if (! $value instanceof stdClass) {
            throw new OperationException(OperationFailure::PayloadUnavailable);
        }

        return $value;
    }

    public function digest(mixed $value, int $maxBytes): string
    {
        return hash('sha256', $this->canonical($value, $maxBytes));
    }
}
