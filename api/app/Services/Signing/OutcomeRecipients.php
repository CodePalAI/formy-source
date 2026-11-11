<?php

namespace App\Services\Signing;

use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use Illuminate\Support\Facades\Log;

/**
 * Who hears how a signing round ended, and which of them may receive its
 * signed PDF.
 *
 * The announcement of a declined round and the delivery of a completed
 * round's signed copy answer both questions here, so the two can never
 * disagree about who was part of the round or who may see what.
 *
 * The parties are everyone who was actually part of the round (invited, or
 * acted), the form's owner, and the respondent when the owner lets them hear
 * about the round and an address for them can be found. A party never gets a
 * copy that holds answers the form keeps from them: a signer whose step hides
 * a field that was answered, or a respondent when the PDF prints hidden
 * fields that carry an answer. The owner sees everything anyway.
 */
final class OutcomeRecipients
{
    public const ROLE_OWNER = 'owner';
    public const ROLE_PARTICIPANT = 'participant';
    public const ROLE_RESPONDENT = 'respondent';

    /**
     * One entry per address (lowercased), in the order the parties joined:
     * signers by routing order, then the owner, then the respondent.
     *
     * @return list<array{email:string, locale:string, roles:list<string>, copy:bool, owner:bool}>
     */
    public static function for(FormSubmission $submission): array
    {
        $form = $submission->form;

        if (! $form) {
            return [];
        }

        $answered = self::answeredFieldIds($submission);
        $recipients = [];

        $participants = $submission->participants()
            ->where('revision', $submission->revision)
            ->orderBy('routing_order')
            ->orderBy('id')
            ->get();
        $stepIds = $participants->pluck('form_signing_step_id')->filter()->unique()->values();
        $steps = $stepIds->isEmpty()
            ? collect()
            : FormSigningStep::query()->whereIn('id', $stepIds)->get()->keyBy('id');

        foreach ($participants as $participant) {
            // Only people who were actually part of this. Someone whose link
            // expired unopened learns nothing from "the thing you never saw
            // is finished", but anyone who acted must always be told, even
            // if the invitation record is incomplete.
            if ($participant->invited_at === null && $participant->completed_at === null) {
                continue;
            }

            $step = $steps->get($participant->form_signing_step_id);
            $hidden = $step ? array_map('strval', array_values((array) ($step->hidden_field_ids ?? []))) : [];

            self::add(
                $recipients,
                (string) $participant->email,
                $participant->locale ?: (string) config('app.locale', 'he'),
                self::ROLE_PARTICIPANT,
                array_intersect($hidden, $answered) === [],
            );
        }

        $owner = $form->creator;

        if ($owner?->email) {
            self::add($recipients, (string) $owner->email, (string) config('app.locale', 'he'), self::ROLE_OWNER, true);
        }

        $respondent = self::respondentEmail($submission, $form);

        if ($respondent !== null) {
            self::add(
                $recipients,
                $respondent,
                self::respondentLocale($form),
                self::ROLE_RESPONDENT,
                self::respondentMayReceiveCopy($submission, $form, $answered),
            );
        }

        return array_values(array_map(fn (array $entry) => [
            'email' => $entry['email'],
            'locale' => $entry['locale'],
            'roles' => $entry['roles'],
            // The owner sees every answer on the dashboard already. Anyone
            // else gets the copy only when none of their roles forbids it.
            'copy' => $entry['owner'] || ! $entry['denied'],
            'owner' => $entry['owner'],
        ], $recipients));
    }

    /**
     * The respondent's address, or null when the owner keeps the round from
     * them or none can be found.
     *
     * In order: the address the response was explicitly sent to (a bulk or
     * fill-link send); the answer the owner pointed at; the address the
     * respondent verified with a code when signing; and, only when the owner
     * left the choice automatic, the first email question in form order that
     * holds a valid address. A configured question left blank does not fall
     * through to another email question, which may well hold someone else's
     * address (a tenant's, a manager's).
     */
    public static function respondentEmail(FormSubmission $submission, Form $form): ?string
    {
        $settings = (array) ($form->signing_flow_settings ?? []);

        if (($settings['notify_respondent'] ?? true) === false
            || ($settings['respondent_outcome_email'] ?? true) === false) {
            return null;
        }

        $meta = (array) ($submission->meta ?? []);
        $data = (array) ($submission->data ?? []);

        $explicit = self::validEmail($meta['signing_addressing']['recipient_email'] ?? null);
        if ($explicit !== null) {
            return $explicit;
        }

        $emailFieldIds = self::emailFieldIds($form);
        $configured = $settings['respondent_email_field_id'] ?? null;
        // A configured question that has since been deleted, or is no longer
        // an email question, cannot be followed, so the choice is automatic.
        $configured = is_string($configured) && in_array($configured, $emailFieldIds, true) ? $configured : null;

        if ($configured !== null) {
            $answer = self::validEmail($data[$configured] ?? null);
            if ($answer !== null) {
                return $answer;
            }
        }

        $verified = self::validEmail($meta['signature_evidence']['identity']['email'] ?? null);
        if ($verified !== null) {
            return $verified;
        }

        if ($configured === null) {
            foreach ($emailFieldIds as $fieldId) {
                $answer = self::validEmail($data[$fieldId] ?? null);
                if ($answer !== null) {
                    return $answer;
                }
            }
        }

        Log::info('signing.outcome.respondent_unaddressed', [
            'submission_id' => $submission->id,
            'form_id' => $form->id,
        ]);

        return null;
    }

    /**
     * Author-hidden questions are never shown to the respondent. When the
     * PDF prints them and one of them holds an answer, the respondent must
     * not receive that PDF. Both the live form and the form as it was
     * frozen for this round are read, since the PDF is rendered from the
     * frozen one.
     *
     * @param  list<string>  $answered
     */
    private static function respondentMayReceiveCopy(FormSubmission $submission, Form $form, array $answered): bool
    {
        $snapshot = self::formSnapshot($submission);
        $printsHidden = ! empty(((array) ($form->pdf_settings ?? []))['include_hidden_fields'])
            || ! empty(((array) ($snapshot['pdf_settings'] ?? []))['include_hidden_fields']);

        if (! $printsHidden) {
            return true;
        }

        $properties = array_merge(
            is_array($form->properties) ? $form->properties : [],
            is_array($snapshot['properties'] ?? null) ? $snapshot['properties'] : [],
        );

        foreach ($properties as $property) {
            if (is_array($property) && ! empty($property['hidden'])
                && in_array((string) ($property['id'] ?? ''), $answered, true)) {
                return false;
            }
        }

        return true;
    }

    /**
     * The form as this round froze it, when it did. A first round that
     * predates per-round snapshots renders from the signing evidence's copy.
     *
     * @return array<string,mixed>
     */
    public static function formSnapshot(FormSubmission $submission): array
    {
        $meta = (array) ($submission->meta ?? []);
        $snapshot = $meta['signing_form_snapshots'][(string) $submission->revision]['form']
            ?? ((int) $submission->revision === 0 ? ($meta['signature_evidence']['form_snapshot'] ?? null) : null);

        return is_array($snapshot) ? $snapshot : [];
    }

    /**
     * @return list<string>
     */
    private static function answeredFieldIds(FormSubmission $submission): array
    {
        $ids = [];

        foreach ((array) ($submission->data ?? []) as $fieldId => $value) {
            if (filled($value)) {
                $ids[] = (string) $fieldId;
            }
        }

        return $ids;
    }

    /**
     * @return list<string>
     */
    private static function emailFieldIds(Form $form): array
    {
        $ids = [];

        foreach (is_array($form->properties) ? $form->properties : [] as $property) {
            if (is_array($property) && ($property['type'] ?? null) === 'email' && filled($property['id'] ?? null)) {
                $ids[] = (string) $property['id'];
            }
        }

        return $ids;
    }

    private static function respondentLocale(Form $form): string
    {
        return in_array($form->language, ['he', 'en'], true)
            ? $form->language
            : (string) config('app.locale', 'he');
    }

    private static function validEmail(mixed $value): ?string
    {
        if (! is_string($value)) {
            return null;
        }

        $value = trim($value);

        return $value !== '' && filter_var($value, FILTER_VALIDATE_EMAIL) !== false ? $value : null;
    }

    /**
     * @param  array<string,array{email:string, locale:string, roles:list<string>, owner:bool, denied:bool}>  $recipients
     */
    private static function add(array &$recipients, string $email, string $locale, string $role, bool $mayReceiveCopy): void
    {
        $key = mb_strtolower(trim($email));

        if ($key === '') {
            return;
        }

        // One address gets one mail, in the language of its first role.
        $entry = $recipients[$key] ?? [
            'email' => $key,
            'locale' => $locale,
            'roles' => [],
            'owner' => false,
            'denied' => false,
        ];

        if (! in_array($role, $entry['roles'], true)) {
            $entry['roles'][] = $role;
        }
        $entry['owner'] = $entry['owner'] || $role === self::ROLE_OWNER;
        $entry['denied'] = $entry['denied'] || ! $mayReceiveCopy;

        $recipients[$key] = $entry;
    }
}
