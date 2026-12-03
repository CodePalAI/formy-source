<?php

namespace App\Service\Plans;

final readonly class EntitlementRootPlan
{
    public function __construct(
        public EntitlementReadSet $readSet,
        public array $workspaceRevisions,
        public array $userIds,
        public array $dependentUserIds,
        public array $owners,
        public array $accountUserIds,
    ) {
    }

    public function equals(self $other): bool
    {
        return $this->workspaceRevisions === $other->workspaceRevisions
            && $this->userIds === $other->userIds
            && $this->dependentUserIds === $other->dependentUserIds
            && $this->accountUserIds === $other->accountUserIds
            && $this->owners === $other->owners;
    }
}
