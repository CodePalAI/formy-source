<?php

namespace App\Models\Integration;

use App\Integrations\Handlers\ZapierIntegration;
use App\Models\Forms\Form;
use App\Models\Traits\LocksFormIntegrationParent;
use App\Service\Security\PublicWebhookUrl;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Support\Facades\Http;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

class FormZapierWebhook extends Model
{
    use HasFactory;
    use LocksFormIntegrationParent;
    use SoftDeletes {
        LocksFormIntegrationParent::restore insteadof SoftDeletes;
        SoftDeletes::restore as private restoreWithoutParentLock;
    }

    protected $table = 'form_zapier_webhooks';

    protected $fillable = [
        'form_id',
        'hook_url',
    ];

    /**
     * Relationships
     */
    public function form()
    {
        return $this->belongsTo(Form::class);
    }

    public function triggerHook(array $data)
    {
        Http::throw()
            ->withOptions(PublicWebhookUrl::requestOptions($this->hook_url))
            ->post(
                $this->hook_url,
                ZapierIntegration::formatWebhookData($this->form, $data)
            );
    }
}
