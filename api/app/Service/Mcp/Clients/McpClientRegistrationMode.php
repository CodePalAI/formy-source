<?php

namespace App\Service\Mcp\Clients;

enum McpClientRegistrationMode: string
{
    case Cimd = 'cimd';
    case Dynamic = 'dynamic';
    case PreRegistered = 'pre_registered';
}
