<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Service\Plans\EntitlementReadSet;
use LogicException;

/** Serializable event facts, never initialization or execution authority. */
final readonly class NativeFormCreationContext
{
    public const PROFILE = 'mcp_blank_v1';

    public function __construct(
        public string $profile,
        public int $actorId,
        public int $workspaceId,
        public int $formId,
    ) {
        if ($profile !== self::PROFILE || ! EntitlementReadSet::identifier($actorId)
            || ! EntitlementReadSet::identifier($workspaceId) || ! EntitlementReadSet::identifier($formId)) {
            throw new LogicException('Invalid native form creation context.');
        }
    }

    public function suppressesOptionalEffects(Form $form): bool
    {
        if ($this->profile !== self::PROFILE || $form->getKey() !== $this->formId
            || ! EntitlementReadSet::identifier($this->actorId)
            || ! EntitlementReadSet::identifier($this->workspaceId)) {
            throw new LogicException('Invalid native form creation event binding.');
        }

        // A queued event can rehydrate a subsequently edited or moved Form.
        return true;
    }
}
