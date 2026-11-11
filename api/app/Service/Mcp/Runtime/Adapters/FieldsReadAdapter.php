<?php

namespace App\Service\Mcp\Runtime\Adapters;

use App\Models\Forms\Form;
use App\Service\Mcp\Runtime\McpReadOperation;
use App\Service\Mcp\Projections\FieldSelection;
use stdClass;

final readonly class FieldsReadAdapter extends FormMetadataAdapter
{
    public function operation(): McpReadOperation
    {
        return McpReadOperation::Fields;
    }

    protected function project(Form $form, FieldSelection $selection): stdClass
    {
        return (object) [
            'workspace_id' => $form->workspace_id,
            'form_id' => $form->id,
            'fields' => $this->projector->fields($this->snapshots->properties($form, $selection), $selection),
        ];
    }
}
