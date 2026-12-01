<?php

namespace App\Service\Security;

use InvalidArgumentException;

/**
 * The receiver's host name did not resolve. Unlike the other refusals in
 * PublicWebhookUrl, which describe the URL itself, this one can clear up on
 * its own (a resolver hiccup, a DNS change still propagating), so a delivery
 * may try again later. Still an InvalidArgumentException for every caller
 * that only wants to know the URL was refused.
 */
class UnresolvedWebhookHostException extends InvalidArgumentException
{
}
