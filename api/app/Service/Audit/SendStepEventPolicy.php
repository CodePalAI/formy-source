<?php

namespace App\Service\Audit;

use App\Http\Requests\Audit\TrackAuditEventRequest;
use App\Models\AdminAuditLog;
use App\Models\Forms\Form;
use App\Service\Forms\TemplateSourceAttribution;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Gate;
use Tymon\JWTAuth\Exceptions\JWTException;

/**
 * What an author did on the way from a saved draft to a link in someone
 * else's hands: the "ready to send" card on the share page, then the send
 * buttons once the form is live.
 *
 * The share page is a form page, where the browser may only report through a
 * fixed contract (see AuthoringRoutePolicy). This is that contract for the
 * send step: a step and an action from fixed lists, nothing typed by anyone.
 * The template the form started from is read here, from the form's own
 * `form.created` row, rather than accepted from the browser; a template slug
 * and its CTA ref are catalog values, not personal data. The signup ref is the
 * actor's, joined through `actor_id`.
 *
 * A share action is an intent (a WhatsApp window opened, a link copied), never
 * a delivery: nothing here says the message was sent or read.
 */
class SendStepEventPolicy
{
    public const CONTRACT = 'send-step-v1';

    public const EVENT = 'form.send_step';

    public const PATH = '/forms/[form]/show/share';

    /** @var array<string, list<string>> */
    public const STEPS = [
        // The draft's card: seen, published from, or left for the editor.
        'ready_to_send' => ['viewed', 'publish', 'verify', 'edit'],
        // The live form's send buttons.
        'share' => ['whatsapp', 'email', 'copy_link', 'prefill', 'open_form'],
    ];

    /** @return array{form: Form, meta: array<string, mixed>}|null */
    public function resolve(TrackAuditEventRequest $request): ?array
    {
        $properties = $request->validated('properties') ?? [];
        $step = $properties['step'] ?? null;
        $action = $properties['action'] ?? null;
        if (!config('audit.tracking.authoring_enabled', true)
            || $request->validated('event') !== self::EVENT
            || ($properties['send_contract'] ?? null) !== self::CONTRACT
            || !is_string($step) || !isset(self::STEPS[$step])
            || !in_array($action, self::STEPS[$step], true)
            || $request->validated('url') !== self::PATH
            || $request->validated('path') !== self::PATH) {
            return null;
        }

        $user = $request->user();
        if (!$user || $user->admin || $user->moderator || $user->template_editor || $user->is_blocked) {
            return null;
        }
        try {
            $claims = Auth::guard('api')->payload();
            if ($claims->get('impersonating') || $claims->get('admin_impersonating')) {
                return null;
            }
        } catch (JWTException) {
            return null;
        }

        $id = $request->validated('target_id');
        if (!is_string($id) || !preg_match('/^[1-9][0-9]{0,15}$/D', $id)) {
            return null;
        }
        $form = Form::query()->select(['id', 'workspace_id', 'creator_id'])->find($id);
        // Ownership first, as in AuthoringRoutePolicy: the beacon must not
        // become a way to learn which form ids exist.
        if (!$form || !$user->ownsForm($form) || !Gate::forUser($user)->allows('view', $form)) {
            return null;
        }

        return [
            'form' => $form,
            'meta' => [
                'send_contract' => self::CONTRACT,
                'step' => $step,
                'action' => $action,
                'template_source' => $this->templateSource($form),
                'reported_by' => 'client',
            ],
        ];
    }

    /**
     * The template the form was created from, as its creation row recorded it,
     * under the same rules TemplateActivationReport counts by.
     *
     * @return array{status: string, slug?: string, ref?: string}
     */
    private function templateSource(Form $form): array
    {
        $created = AdminAuditLog::forTarget($form->getMorphClass(), $form->id)
            ->where('action', 'form.created')
            ->where('status', AdminAuditLog::STATUS_SUCCESS)
            ->orderBy('id')
            ->first(['meta', 'actor_id', 'actor_type', 'impersonator_id']);
        $source = $created?->meta['template_source'] ?? null;
        if (!is_array($source) || ($source['contract'] ?? null) !== TemplateSourceAttribution::CONTRACT
            || $created->actor_type !== AdminAuditLog::ACTOR_USER || $created->impersonator_id !== null
            || (int) $created->actor_id !== (int) $form->creator_id) {
            return ['status' => 'unknown'];
        }
        $status = $source['status'] ?? null;
        if ($status !== 'public_template') {
            return ['status' => in_array($status, ['not_selected', 'unavailable'], true) ? $status : 'unknown'];
        }
        if (!TemplateSourceAttribution::validSlug($source['slug'] ?? null)) {
            return ['status' => 'unknown'];
        }

        return [
            'status' => 'public_template',
            'slug' => $source['slug'],
            ...(TemplateSourceAttribution::validRef($source['ref'] ?? null) ? ['ref' => $source['ref']] : []),
        ];
    }
}
