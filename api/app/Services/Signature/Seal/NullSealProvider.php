<?php

declare(strict_types=1);

namespace App\Services\Signature\Seal;

use App\Models\Forms\FormSubmission;

/**
 * Default no-op sealing backend. Records that no cryptographic seal was applied
 * so the evidence is explicit ("skipped") rather than silently absent. Bound
 * when sealing is disabled or `signature.seal.driver` is explicitly `null`.
 * It is not a fallback for an unsupported enabled driver.
 */
class NullSealProvider implements SealProvider
{
    public function name(): string
    {
        return 'null';
    }

    public function seal(FormSubmission $submission): SealResult
    {
        return SealResult::skipped($this->name());
    }
}
