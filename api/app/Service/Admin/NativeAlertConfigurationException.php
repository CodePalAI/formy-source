<?php

namespace App\Service\Admin;

use RuntimeException;

final class NativeAlertConfigurationException extends RuntimeException
{
    public function __construct()
    {
        parent::__construct('The native operator notification configuration is unavailable.');
    }
}
