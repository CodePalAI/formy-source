<?php

namespace App\Observers\Audit;

use App\Models\Forms\Form;
use App\Service\Audit\AuditLogger;
use Illuminate\Support\Arr;

/**
 * Form lifecycle: created, edited, published, deleted, restored.
 *
 * "Who edited this form and when" is the second question the console gets
 * asked, after "who touched this account", and it has to answer *which* edit —
 * so `updated` records the names of the attributes that changed rather than a
 * bare "form was saved". The values themselves are not copied: a form's
 * `properties` is the entire field definition and would blow the meta budget
 * on every keystroke-triggered autosave.
 *
 * The exceptions are the handful of fields whose *value* is the story — the
 * visibility switch, the title, the slug — which are recorded before and
 * after, because "it went from public to closed" is not reconstructable from
 * a list of column names.
 */
class FormAuditObserver
{
    /**
     * Attributes whose old and new values are worth keeping. Everything else
     * is reported by name only.
     */
    private const TRACKED_VALUES = ['visibility', 'title', 'slug', 'workspace_id', 'closes_at', 'custom_domain'];

    /**
     * Columns that change on their own — a cache warm, a counter bump — and
     * would otherwise fill the log with edits nobody made.
     */
    private const NOISE = ['updated_at', 'views_count', 'submissions_count', 'last_edited_at', 'auto_increment_state', 'authored_at', 'auto_kept_at', 'auto_keep_key'];

    public function created(Form $form): void
    {
        AuditLogger::recordAfterCommit('form.created', [
            'target' => $form,
            'workspace_id' => $form->workspace_id,
            'summary' => 'Form created.',
            'url' => $this->editorUrl($form),
            'meta' => array_filter([
                'title' => $form->title,
                'slug' => $form->slug,
                'visibility' => $form->visibility,
                'share_url' => $this->shareUrl($form),
                'workspace_id' => $form->workspace_id,
                'template_source' => $form->templateSourceContext,
            ], static fn ($value) => $value !== null),
        ]);
    }

    public function updated(Form $form): void
    {
        // A restore is an update with `deleted_at` going to null. It gets its
        // own action rather than being reported as "the deleted_at column
        // changed", which is true and useless.
        if ($form->wasChanged('deleted_at') && $form->deleted_at === null) {
            return;
        }

        $changed = array_values(array_diff(array_keys($form->getChanges()), self::NOISE));
        if ($changed === []) {
            return;
        }

        $meta = [
            'changed' => $changed,
            'title' => $form->title,
            'slug' => $form->slug,
            'share_url' => $this->shareUrl($form),
        ];

        foreach (self::TRACKED_VALUES as $attribute) {
            if (!in_array($attribute, $changed, true)) {
                continue;
            }

            $meta['changes'][$attribute] = [
                'from' => Arr::get($form->getOriginal(), $attribute),
                'to' => $form->getAttribute($attribute),
            ];
        }

        // A visibility flip is the change most likely to be the reason someone
        // opened this log, so it is its own action instead of one entry in a
        // list of column names.
        $action = in_array('visibility', $changed, true) ? 'form.visibility_changed' : 'form.updated';

        AuditLogger::recordAfterCommit($action, [
            'target' => $form,
            'workspace_id' => $form->workspace_id,
            'summary' => $action === 'form.visibility_changed'
                ? 'Form visibility changed.'
                : 'Form edited.',
            'url' => $this->editorUrl($form),
            'meta' => $meta,
        ]);
    }

    public function deleted(Form $form): void
    {
        AuditLogger::recordAfterCommit('form.deleted', [
            'target' => $form,
            'workspace_id' => $form->workspace_id,
            'summary' => 'Form moved to trash.',
            'meta' => array_filter([
                'title' => $form->title,
                'slug' => $form->slug,
                'share_url' => $this->shareUrl($form),
            ], static fn ($value) => $value !== null),
        ]);
    }

    public function restored(Form $form): void
    {
        AuditLogger::recordAfterCommit('form.restored', [
            'target' => $form,
            'workspace_id' => $form->workspace_id,
            'summary' => 'Form restored from trash.',
            'url' => $this->editorUrl($form),
            'meta' => array_filter([
                'title' => $form->title,
                'slug' => $form->slug,
            ], static fn ($value) => $value !== null),
        ]);
    }

    public function forceDeleted(Form $form): void
    {
        AuditLogger::recordAfterCommit('form.force_deleted', [
            'target' => $form,
            'workspace_id' => $form->workspace_id,
            'summary' => 'Form permanently deleted.',
            'meta' => array_filter([
                'title' => $form->title,
                'slug' => $form->slug,
            ], static fn ($value) => $value !== null),
        ]);
    }

    /**
     * The console link an operator will actually want to follow, recorded on
     * the row so the audit table can offer it without re-deriving a route from
     * a slug that may since have changed.
     */
    private function editorUrl(Form $form): ?string
    {
        $slug = trim((string) $form->slug);

        return $slug === '' ? null : front_url('/forms/' . $slug . '/show');
    }

    private function shareUrl(Form $form): ?string
    {
        try {
            return $form->share_url;
        } catch (\Throwable) {
            // `share_url` reaches for the custom domain and the front-end URL
            // config; neither is worth failing an audit write over.
            return null;
        }
    }
}
