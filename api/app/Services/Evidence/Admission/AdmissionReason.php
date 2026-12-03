<?php

declare(strict_types=1);

namespace App\Services\Evidence\Admission;

final readonly class AdmissionReason
{
    public function __construct(public string $code, public ?string $message = null)
    {
    }

    public function toArray(): array
    {
        return [
            'code' => $this->code,
            'message' => $this->message ?? trans("evidence.admission.{$this->code}"),
        ];
    }
}
