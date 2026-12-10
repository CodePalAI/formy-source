<?php

namespace App\Http\Resources;

use App\Http\Middleware\Form\ProtectedForm;
use App\Service\Forms\CaptchaConfig;
use App\Service\Forms\FormRichTextPurifier;
use App\Service\Payments\FormPaymentState;
use App\Service\Payments\PaymentBlock;
use App\Service\Plans\PlanPolicy;
use App\Service\Auth\CurrentActor;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use App\Models\User as UserModel;

class FormResource extends JsonResource
{
    private array $cleanings = [];
    private ?string $journeySurface = null;
    private ?string $documentTemplateRevision = null;

    public function withDocumentTemplateRevision(?string $revision): self
    {
        $this->documentTemplateRevision = $revision;

        return $this;
    }

    /**
     * Formy: serialized as one entry in a list of forms. The per-form extras
     * only a single form's page shows (batch fill's tab) are left out, so a
     * list costs the same number of queries however many forms it holds.
     */
    private bool $listed = false;

    public function listed(): self
    {
        $this->listed = true;

        return $this;
    }

    protected static function newCollection($resource)
    {
        return new class ($resource, static::class) extends AnonymousResourceCollection {
            public function toArray(Request $request)
            {
                $this->collection->each(fn ($item) => $item instanceof FormResource ? $item->listed() : null);
                $rows = parent::toArray($request);
                WorkspaceResource::primeStorageUsage($request, array_column($rows, 'workspace'));

                return $rows;
            }
        };
    }

    public function withJourneyContext(string $surface): self
    {
        $this->journeySurface = $surface;

        return $this;
    }

    /**
     * When true, the resource is being served to a backoffice admin for
     * read-only inspection. Admins are not form owners, so they still get
     * the non-owner (public-shaped) payload — but the password-protection
     * truncation is bypassed so operators can see the form structure of
     * any form, including password-protected ones. Owner-only operational
     * data (submissions URL, password, integrations) stays gated behind
     * `userIsFormOwner()`, keeping the admin view strictly read-only.
     */
    private bool $adminView = false;

    /**
     * FormCleaner reads the form through this resource and fills the model
     * back from what it gets. That read has to carry the stored definition:
     * given a respondent's view of the payment block, the model would lose
     * the block's connection for the rest of the request.
     */
    private bool $definitionRead = false;

    public function asDefinitionRead(): self
    {
        $this->definitionRead = true;

        return $this;
    }

    /**
     * Transform the resource into an array.
     *
     * @param  \Illuminate\Http\Request  $request
     * @return array
     */
    public function toArray($request)
    {
        if (!$this->adminView && !$this->userIsFormOwner() && ProtectedForm::isProtected($request, $this->resource)) {
            return $this->getProtectedForm();
        }

        // Owner/Member view: readonly members can see everything except password
        $ownerData = [];
        if ($this->userIsFormOwner()) {
            $ownerData = [
                ...($this->resource->exists
                    ? ['definition_revision' => $this->definition_revision, 'etag' => $this->resource->definitionEtag()]
                    : []),
                'views_count' => $this->views_count,
                'submissions_count' => $this->submissions_count,
                'redirect_url' => $this->redirect_url,
                'ending_rules' => $this->ending_rules ?? [],
                'submissions_url' => $this->submissions_url,
                'database_fields_update' => $this->database_fields_update,
                'clear_empty_fields_on_update' => $this->clear_empty_fields_on_update,
                'cleanings' => $this->getCleanigns(),
                'can_be_indexed' => $this->can_be_indexed,
                'password' => $this->password,
                'tags' => $this->tags,
                'visibility' => $this->visibility,
                'removed_properties' => $this->removed_properties,
                'last_edited_human' => $this->updated_at?->diffForHumans(),
                'seo_meta' => $this->seo_meta,
                'submission_retention_value' => $this->submission_retention_value,
                'submission_retention_unit' => $this->submission_retention_unit,
                'plan_tier' => $this->workspace?->plan_tier,
                // What a save took away and the plan still cannot carry.
                // Owner-only: it names what this workspace is missing, which is
                // nobody else's business, and only the owner can act on it.
                'plan_stripped_features' => PlanPolicy::outstandingStrippedFeatures($this->resource),
            ];

            if ($this->userIsReadonly()) {
                unset($ownerData['password']);
            } elseif ($this->resource->exists && !$this->listed) {
                // Formy batch fill: whether the form's "מילוי מרוכז" tab is
                // offered. Shown on a form it can fill, and on one that still
                // has a list after it stopped being eligible, so the owner can
                // read why. Never for a read-only member, and only on a single
                // form: a list of forms has no tabs, and would pay two queries
                // per form for it.
                $ownerData['batch_fill'] = [
                    'enabled' => \App\Services\BatchFill\BatchFillEligibility::deploymentEnabled(),
                    'eligible' => app(\App\Services\BatchFill\BatchFillEligibility::class)->isEligible($this->resource),
                    'has_list' => \App\Models\BatchFill\BatchFillList::query()->where('form_id', $this->resource->id)->exists(),
                ];
            }
            if ($this->resource->exists && !$this->listed) {
                // "שמירה והמשך אחר כך": respondents saved drafts here, so the
                // responses table shows its in-progress rows even when the
                // form does not collect partial responses on its own.
                $ownerData['has_saved_drafts'] = $this->resource->hasSavedDrafts();
            }
        }

        $payload = array_merge(parent::toArray($request), $ownerData, [
            ...($this->resource->exists ? ['definition_revision' => $this->definition_revision] : []),
            'journey_context' => $this->journeySurface && !$this->adminView
                ? app(\App\Service\Journey\JourneyFormProof::class)->mint($this->resource, $this->journeySurface, $request)
                : null,
            // Empty JSON objects are stored as arrays; keep the wire type stable for editor change tracking.
            'settings' => $this->settings === [] ? new \stdClass() : ($this->settings ?? new \stdClass()),
            // Exposed publicly on purpose: the respondent has to be told
            // before they submit that the form goes on to other people.
            // "I thought I was done" is where the support tickets come from.
            'signing_flow_enabled' => (bool) $this->signing_flow_enabled,
            'signing_flow_notify_respondent' => (bool) $this->signing_flow_enabled
                && (($this->signing_flow_settings['notify_respondent'] ?? true) === true),
            'signing_flow_steps' => $this->signing_flow_enabled
                ? $this->signingSteps()->orderBy('routing_order')->get()
                    ->map(fn ($step) => [
                        'routing_order' => $step->routing_order,
                        'action' => $step->action,
                        // Only the role label. Publishing the recipients'
                        // email addresses to every visitor would leak a
                        // company's management structure to the public.
                        'label' => $step->label,
                    ])->all()
                : [],
            'signing_document_type' => $this->signing_document_type,
            'signing_evidence_profile' => $this->signing_evidence_profile,
            'signing_signer_capacity' => $this->signing_signer_capacity,
            'evidence' => $this->publicEvidenceBlock(),
            'is_pro' => $this->workspaceIsPro(),
            'features' => $this->workspace
                ? \App\Service\Plans\PlanPolicy::workspaceFeatures($this->workspace)
                : [],
            'is_trialing' => $this->workspaceIsTrialing(),
            'workspace_id' => $this->workspace_id,
            'workspace' => $this->userIsFormOwner()
                ? new WorkspaceResource($this->workspace)
                : (new WorkspaceResource($this->workspace))->restrictForGuest(),
            'is_closed' => $this->is_closed,
            // All a respondent learns about the owner's signed-document balance:
            // that this form cannot be completed right now. Only when every
            // completion must sign and none are left (SignedQuotaGate); never
            // the numbers or the plan.
            ...($this->journeySurface === 'public'
                ? ['temporarily_unavailable' => \App\Service\Plans\SignedQuotaGate::refusesEveryCompletion($this->resource)]
                : []),
            'size' => $this->size,
            'is_password_protected' => false,
            'has_password' => $this->has_password,
            'max_number_of_submissions_reached' => $this->max_number_of_submissions_reached,
            'form_pending_submission_key' => $this->form_pending_submission_key,
            'max_file_size' => $this->workspace->max_file_size / 1000000,
            'auto_save' => $this->getAutoSave(),
            'presentation_style' => $this->presentation_style ?? 'classic',
            'cover_settings' => $this->cover_settings ?? new \stdClass(),
            'logo_settings' => $this->logo_settings ?? new \stdClass(),
            'translations' => $this->translations === [] ? new \stdClass() : ($this->translations ?? new \stdClass()),
            // Formy PDF feature (Phase 2): per-form delivery toggles.
            // Always exposed (even to non-owners) because the public
            // form / thank-you page reads `show_on_thank_you` to decide
            // whether to render the download button. Sensitive routes
            // (signed-link minting) re-authorise on the server.
            'pdf_settings' => $this->pdf_settings ?? new \stdClass(),
            'document_template' => $this->journeySurface === 'public' && ! $this->userIsFormOwner()
                && ($this->is_closed || $this->max_number_of_submissions_reached)
                    ? null
                    : \App\Services\Pdf\FormDocumentTemplate::descriptor($this->resource, $this->documentTemplateRevision),
            'document_templates_available' => $this->documentTemplatesAvailable(),
            // The respondent's browser needs a site key to render the widget.
            // Serving the API's keys keeps both halves of the captcha in sync:
            // a deployment that configured the API but not the client's
            // NUXT_PUBLIC_* env used to hide the widget while the API kept
            // demanding a token, leaving the form un-submittable. Keyed by
            // provider so switching provider in the editor cannot leave a
            // stale key behind. Site keys are public by design.
            'captcha_site_keys' => CaptchaConfig::siteKeys(),
        ]);

        // The editor and the backoffice render text blocks from this read
        // too, so content stored before it was purified on save is cleaned
        // here. Lists skip it: no list renders a text block.
        if (!$this->listed) {
            $payload = FormRichTextPurifier::purify($payload);
        }

        // "שמירה והמשך אחר כך" is offered on this page: on, on the owner's
        // plan, and never beside protected evidence, which takes no drafts.
        $payload['offers_save_for_later'] = $this->resource->offersSaveForLater()
            && (($payload['evidence']['profile'] ?? null) !== 'protected');

        return $this->withPaymentView($payload);
    }

    /**
     * Formy payments. The owner learns whether the form can take payments
     * right now, and why not. Anyone else sees what the summary card needs:
     * never which connection takes the money or where the payer's details
     * are copied to (PaymentBlock::publicView), and only whether the form
     * can take a payment and whether it is a test.
     */
    private function withPaymentView(array $payload): array
    {
        if ($this->definitionRead || PaymentBlock::find($payload['properties'] ?? null) === null) {
            return $payload;
        }

        $isOwner = $this->userIsFormOwner();
        if (!$isOwner) {
            $payload['properties'] = array_map(
                static fn ($property) => PaymentBlock::isProviderBlock($property) ? PaymentBlock::publicView($property) : $property,
                $payload['properties'],
            );
        }

        if (!$this->listed) {
            $state = FormPaymentState::for($this->resource);
            $payload['payment_state'] = $isOwner ? $state?->ownerView() : $state?->publicView();

            // A response would be refused on submit, so the respondent is told
            // before filling anything in, in the words the signed-documents
            // gate already uses, and never why.
            if (!$isOwner && $this->journeySurface === 'public' && $state !== null && !$state->isReady()) {
                $payload['temporarily_unavailable'] = true;
            }
        }

        return $payload;
    }

    private function publicEvidenceBlock(): ?array
    {
        if ($this->journeySurface !== 'public') {
            return null;
        }

        $decision = app(\App\Services\Evidence\Admission\ProfileAdmission::class)->evaluate($this->resource);
        if ($decision === null) {
            return null;
        }
        if ($decision->profile !== 'protected') {
            return ['profile' => $decision->profile];
        }

        $definitionDigest = app(\App\Services\Evidence\Capture\FormDefinitionObject::class)->definitionDigest($this->resource);
        $binding = app(\App\Services\Evidence\Binding\DisplayBinding::class)->issue($this->resource, $definitionDigest);
        $capacityStatement = $decision->capacity === 'self'
            ? null
            : trans("evidence.capacity_statements.{$decision->capacity}", [], $this->language ?: 'he');

        return [
            'profile' => 'protected',
            'availability' => $decision->availability,
            'binding' => $binding['token'],
            'notice_version' => config('evidence.notice_version', 'evidence-notice/v2'),
            'purpose' => $decision->purpose,
            'capacity' => $decision->capacity,
            'capacity_statement' => $capacityStatement,
            'copy' => [
                'session_hours' => (int) config('evidence.copy.session_hours', 24),
                'email_after_verification' => true,
            ],
        ];
    }

    private function documentTemplatesAvailable(): bool
    {
        try {
            return \App\Services\Pdf\FormDocumentTemplate::available();
        } catch (\BadMethodCallException) {
            return false;
        }
    }

    public function setCleanings(array $cleanings)
    {
        $this->cleanings = $cleanings;

        return $this;
    }

    public function withResponse($request, $response): void
    {
        if ($this->resource->exists && $this->userIsFormOwner()) {
            $response->headers->set('ETag', $this->resource->definitionEtag());
        }
    }

    /**
     * Flag this resource as a read-only backoffice admin view. See the
     * `$adminView` property for the security rationale.
     */
    public function asAdminView(): self
    {
        $this->adminView = true;

        return $this;
    }

    private function getProtectedForm()
    {
        return [
            'journey_context' => null,
            ...($this->resource->exists ? ['definition_revision' => $this->definition_revision] : []),
            'id' => $this->id,
            'title' => $this->title,
            'description' => $this->description,
            'slug' => $this->slug,
            'custom_domain' => $this->custom_domain,
            'share_url' => $this->share_url,
            'custom_code' => $this->custom_code,
            'custom_css' => $this->custom_css,
            'dark_mode' => $this->dark_mode,
            'transparent_background' => $this->transparent_background,
            'color' => $this->color,
            'language' => $this->language,
            'theme' => $this->theme,
            'font_family' => $this->font_family,
            'text_size' => $this->text_size ?? 'md',
            'is_password_protected' => true,
            'presentation_style' => $this->presentation_style,
            'has_password' => $this->has_password,
            'width' => 'centered',
            'layout_rtl' => $this->layout_rtl,
            'no_branding' => $this->no_branding,
            'properties' => [],
            'logo_picture' => $this->logo_picture,
            'logo_settings' => $this->logo_settings ?? new \stdClass(),
            'seo_meta' => $this->seo_meta,
            'cover_picture' => $this->cover_picture,
            'cover_settings' => $this->cover_settings ?? new \stdClass(),
        ];
    }

    private function workspaceIsPro()
    {
        return $this->workspace->is_pro ?? $this->is_pro;
    }

    private function workspaceIsTrialing()
    {
        return $this->workspace->is_trialing;
    }

    private function userIsFormOwner()
    {
        $user = $this->currentUser();
        if (!$user instanceof UserModel) {
            return false;
        }

        // Use preloaded workspace users if available to avoid N+1 queries
        if ($this->relationLoaded('workspace') && $this->workspace->relationLoaded('users')) {
            return $this->workspace->users->contains('id', $user->id);
        }

        // Fallback to checking ownership
        return $user instanceof UserModel && $user->ownsForm($this->resource);
    }

    private function userIsReadonly(): bool
    {
        $user = $this->currentUser();
        if (!$user instanceof UserModel) {
            return false;
        }

        // Use preloaded relationships to avoid N+1 when available
        if ($this->relationLoaded('workspace') && $this->workspace->relationLoaded('users')) {
            $pivot = $this->workspace->users->firstWhere('id', $user->id)?->pivot;
            if ($pivot && isset($pivot->role)) {
                return $pivot->role === \App\Models\User::ROLE_READONLY;
            }
        }

        // Minimal query fallback targeting only current user pivot
        return $this->workspace
            ->users()
            ->wherePivot('user_id', $user->id)
            ->wherePivot('role', \App\Models\User::ROLE_READONLY)
            ->exists();
    }

    private function getCleanigns()
    {
        return $this->cleanings;
    }

    /**
     * The inherited Stripe block charges before the form is sent, so its
     * answers must survive the card step. A Cardcom block charges after the
     * submission is saved and leaves the owner's auto-save choice alone.
     */
    private function hasPaymentBlock()
    {
        return array_filter($this->properties ?? [], function ($property) {
            return ($property['type'] ?? null) === 'payment' && !PaymentBlock::isProviderBlock($property);
        });
    }

    private function getAutoSave()
    {
        return $this->hasPaymentBlock() ? true : $this->auto_save;
    }

    private function currentUser(): ?UserModel
    {
        /** @var UserModel|null $actorUser */
        $actorUser = app(CurrentActor::class)->user();
        if ($actorUser instanceof UserModel) {
            return $actorUser;
        }

        if (!Auth::check()) {
            return null;
        }

        /** @var UserModel|null $user */
        $user = Auth::user();
        return $user instanceof UserModel ? $user : null;
    }
}
