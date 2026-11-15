<?php

declare(strict_types=1);

namespace App\Services\Evidence\Admission;

final readonly class AdmissionDecision
{
    /** @param list<AdmissionReason> $reasons @param list<string> $capacityOptions @param array{css: bool, js: bool, blocks: bool} $customCode */
    public function __construct(
        public string $profile,
        public ?string $availability,
        public array $reasons,
        public string $purpose,
        public string $purposeGroup,
        public string $capacity,
        public array $capacityOptions,
        public bool $optedIn,
        public bool $eligibleForOptIn,
        public array $customCode,
    ) {
    }

    public function isProtectedAvailable(): bool
    {
        return $this->profile === 'protected' && $this->availability === 'available';
    }

    public function firstReason(): ?AdmissionReason
    {
        return $this->reasons[0] ?? null;
    }

    public function toArray(): array
    {
        return [
            'profile' => $this->profile,
            'availability' => $this->availability,
            'reasons' => array_map(fn (AdmissionReason $reason): array => $reason->toArray(), $this->reasons),
            'purpose' => $this->purpose,
            'purpose_group' => $this->purposeGroup,
            'capacity' => $this->capacity,
            'capacity_options' => $this->capacityOptions,
            'opted_in' => $this->optedIn,
            'eligible_for_opt_in' => $this->eligibleForOptIn,
            'custom_code' => $this->customCode,
        ];
    }
}
