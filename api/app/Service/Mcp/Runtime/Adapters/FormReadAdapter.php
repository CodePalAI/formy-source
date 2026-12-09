<?php

namespace App\Service\Mcp\Runtime\Adapters;

use App\Models\Forms\Form;
use App\Service\Mcp\Runtime\McpReadOperation;
use App\Service\Mcp\Projections\FieldSelection;
use stdClass;

final readonly class FormReadAdapter extends FormMetadataAdapter
{
    public function operation(): McpReadOperation
    {
        return McpReadOperation::Form;
    }

    protected function project(Form $form, FieldSelection $selection): stdClass
    {
        $this->sources->hydrateForm($form, settings: true);

        return $this->projector->form(
            $this->snapshots->form($form, settings: true),
            $this->snapshots->properties($form, $selection),
            $selection,
        );
    }
}
