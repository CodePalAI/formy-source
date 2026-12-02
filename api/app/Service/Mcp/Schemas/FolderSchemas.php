<?php

namespace App\Service\Mcp\Schemas;

use App\Http\Controllers\Forms\FolderController;

final class FolderSchemas
{
    public static function input(): ValueSchema
    {
        return ValueSchema::object(['workspace_id' => Scalars::id()] + CoreSchemas::pagination());
    }

    public static function folder(): ValueSchema
    {
        return ValueSchema::object([
            'folder_id' => Scalars::id(),
            'workspace_id' => Scalars::id(),
            'name' => ValueSchema::text(80, 1),
            'color' => ValueSchema::enum(FolderController::COLORS),
            'position' => ValueSchema::integer(0),
        ]);
    }
}
