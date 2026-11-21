<?php

namespace App\Service\Mcp\Schemas;

use InvalidArgumentException;
use stdClass;

final readonly class ValidationIssue
{
    public function __construct(public string $path, public ViolationCode $code)
    {
        if (strlen($path) > 256 || ! preg_match('/^\$(?:\.[a-z][a-z0-9_]*|\[[0-9]+])*$/D', $path)) {
            throw new InvalidArgumentException('Issue paths contain only declared schema keys and list offsets, never caller-supplied keys or values.');
        }
    }

    public function toObject(): stdClass
    {
        return (object) ['path' => $this->path, 'code' => $this->code->value];
    }
}
