<?php

namespace App\Exceptions\Workspaces;

use App\Models\Workspace;
use Exception;

class WorkspaceAlreadyExisting extends Exception
{
    public function __construct(public Workspace $workspace)
    {
    }

    public function getErrorMessage()
    {
        return trans('messages.exception.workspace_already_existing');
    }
}
