<?php

namespace App\Integrations\Google\Drive;

class DriveReceiptMismatch extends \RuntimeException
{
    public function __construct()
    {
        parent::__construct('The Drive object does not match this upload receipt.');
    }
}
