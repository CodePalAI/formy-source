<?php

namespace Tests\Mcp\Fixtures;

class NamedCatalogTool extends EchoTool
{
    public function __construct(string $name)
    {
        $this->name = $name;
    }
}
