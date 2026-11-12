<?php

namespace App\Service\Mcp\Artifacts;

use RuntimeException;

final class ArtifactWriteUncertain extends RuntimeException
{
    public function __construct()
    {
        parent::__construct('Private artifact storage did not provide a verifiable write acknowledgement.');
    }
}
