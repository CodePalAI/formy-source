<?php

namespace App\Service\Mcp\Runtime\Adapters;

use App\Models\Forms\Form;
use App\Service\Mcp\Runtime\McpReadOperation;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Collection;
use stdClass;

final readonly class IntegrationsReadAdapter extends FormInventoryAdapter
{
    public function operation(): McpReadOperation
    {
        return McpReadOperation::Integrations;
    }

    protected function rows(Form $form, int $after, int $limit): Collection
    {
        return $form->integrations()->where('id', '>', $after)->orderBy('id')
            ->limit($limit)->get(['id', 'form_id', 'integration_id', 'status']);
    }

    protected function project(Model $row): stdClass
    {
        return $this->projector->integration([
            'id' => $row->id,
            'form_id' => $row->form_id,
            'integration_id' => $row->integration_id,
            'status' => $row->status,
        ]);
    }
}
