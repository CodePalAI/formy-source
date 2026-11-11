<?php

namespace App\Http\Requests\Employees;

use App\Models\Employees\EmployeeCaseItem;
use App\Models\Employees\EmployeePortalLink;
use App\Service\Employees\PortalLinks;

/**
 * A portal request about one item. The token is the credential, so it is
 * checked before the body: an unknown, revoked or expired link is the same
 * bare 404 whatever was sent, and a fix link is refused another item (403)
 * before anything is validated.
 */
trait OpensPortalItem
{
    private ?EmployeePortalLink $openedLink = null;

    private ?EmployeeCaseItem $openedItem = null;

    public function authorize(): bool
    {
        $links = app(PortalLinks::class);
        $this->openedLink = $links->open((string) $this->route('token'), $this);
        $this->openedItem = $links->item($this->openedLink, (string) $this->route('item'));

        return true;
    }

    public function portalLink(): EmployeePortalLink
    {
        return $this->openedLink;
    }

    public function portalItem(): EmployeeCaseItem
    {
        return $this->openedItem;
    }
}
