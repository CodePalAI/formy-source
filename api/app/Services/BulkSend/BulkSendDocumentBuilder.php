<?php

namespace App\Services\BulkSend;

use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use Illuminate\Support\Collection;

/**
 * What one bulk-send document opens with: its answers, and who each signing
 * step goes to.
 *
 * A sheet row, a contact, or a group of rows becomes one document. The
 * sender's value columns are written first; the addresses the round routes on
 * are written last, from the signer list, so they always win. No value column
 * can point a signature, a link or a text message at anyone the signer list
 * did not name.
 *
 * Signer *slots* are how a group's rows map onto the form. A slot is one
 * person the form expects: the recipient (every recipient-mode step), or one
 * email field (every from-field step reading it). Slots are numbered by the
 * order their steps run, so "row order is signing order" holds: the group's
 * first row fills the first slot, its second row the second, and so on.
 * Fixed-address steps are not slots — they go where the owner configured them,
 * in every document.
 *
 * Pure: reads the steps it is given, writes nothing. The row check and the
 * send both build each document through here, so what the check shows is
 * what goes out.
 */
final class BulkSendDocumentBuilder
{
    /**
     * @param Collection<int,FormSigningStep> $steps every step, as configured
     * @param Collection<int,FormSigningStep> $routed steps in the round, by (routing_order, id)
     * @param list<array{index:int,mode:string,field_id:?string,required:bool,label:?string,steps:list<FormSigningStep>}> $slots
     */
    private function __construct(
        private readonly Collection $steps,
        private readonly Collection $routed,
        private readonly array $slots,
    ) {
    }

    public static function for(Form $form): self
    {
        return self::fromSteps($form->signingSteps);
    }

    /** @param iterable<FormSigningStep> $steps */
    public static function fromSteps(iterable $steps): self
    {
        $all = collect($steps)->values();
        $routed = $all
            ->filter(fn (FormSigningStep $step) => (int) $step->routing_order >= 1)
            ->sort(fn (FormSigningStep $a, FormSigningStep $b) => [(int) $a->routing_order, (int) $a->id]
                <=> [(int) $b->routing_order, (int) $b->id])
            ->values();

        // Numbered by the first step each person acts in, so a group's first
        // row is whoever the round asks first — even when that is an
        // email-field step running ahead of the recipient's.
        $slots = [];
        $slotOf = [];
        foreach ($routed as $step) {
            $key = self::slotKey($step);
            if ($key === null || $step->action === FormSigningStep::ACTION_CC) {
                continue;
            }
            if (! isset($slotOf[$key])) {
                $slotOf[$key] = count($slots);
                $slots[] = [
                    'index' => count($slots),
                    'mode' => $step->assignment_mode,
                    'field_id' => $step->assignment_mode === FormSigningStep::ASSIGNMENT_FROM_FIELD
                        ? (string) $step->assigned_field_id
                        : null,
                    // Recipient steps always have somebody: whoever the copy
                    // went to. A field's person is needed when any of their
                    // steps is.
                    'required' => $step->assignment_mode === FormSigningStep::ASSIGNMENT_RECIPIENT,
                    'label' => $step->label,
                    'steps' => [],
                ];
            }
            $slots[$slotOf[$key]]['steps'][] = $step;
            if (! $step->isOptional()) {
                $slots[$slotOf[$key]]['required'] = true;
            }
        }

        // A copy that reads a slot's address goes to that slot's person.
        foreach ($routed as $step) {
            $key = self::slotKey($step);
            if ($step->action === FormSigningStep::ACTION_CC && $key !== null && isset($slotOf[$key])) {
                $slots[$slotOf[$key]]['steps'][] = $step;
            }
        }

        return new self($all, $routed, $slots);
    }

    /** Which person a step is addressed to, when the document (not the form) names them. */
    private static function slotKey(FormSigningStep $step): ?string
    {
        return match (true) {
            $step->assignment_mode === FormSigningStep::ASSIGNMENT_RECIPIENT => 'recipient',
            $step->assignment_mode === FormSigningStep::ASSIGNMENT_FROM_FIELD
                && filled($step->assigned_field_id) => 'field:'.$step->assigned_field_id,
            default => null,
        };
    }

    /**
     * The people a document of this form expects, in signing order.
     *
     * @return list<array{index:int,mode:string,field_id:?string,required:bool,label:?string,steps:list<FormSigningStep>}>
     */
    public function slots(): array
    {
        return $this->slots;
    }

    /** @return Collection<int,FormSigningStep> steps in the round, by (routing_order, id) */
    public function routedSteps(): Collection
    {
        return $this->routed;
    }

    /**
     * One document for one person: every step whose address comes from the
     * document is addressed to them.
     *
     * Exactly what a bulk row has always meant. Every email-field step reads
     * this person's address, and every phone field this person's number (or
     * none, rather than a number a value column supplied).
     *
     * @param array<string,mixed> $prefill sanitized value columns
     * @return array{data:array<string,mixed>,addressing:array<int,array{name?:string,phone?:?string}>,recipient_email:?string,missing_required:list<int>,missing_optional:list<int>,extra:int}
     */
    public function ungrouped(array $prefill, ?string $email, ?string $phone = null, ?string $name = null): array
    {
        $data = $prefill;
        foreach ($this->steps as $step) {
            if ($step->assignment_mode === FormSigningStep::ASSIGNMENT_FROM_FIELD && filled($step->assigned_field_id)) {
                $data[$step->assigned_field_id] = $email;
            }
            if (! filled($step->assigned_phone_field_id)) {
                continue;
            }
            if (filled($phone)) {
                $data[$step->assigned_phone_field_id] = $phone;
            } else {
                unset($data[$step->assigned_phone_field_id]);
            }
        }

        $signer = ['email' => $email, 'name' => $name, 'phone' => $phone];
        $addressing = [];
        foreach ($this->routed as $step) {
            if (! $this->isSignerAddressed($step)) {
                continue;
            }
            $override = $this->overrideFor($step, $signer);
            if ($override !== []) {
                $addressing[(int) $step->id] = $override;
            }
        }

        return [
            'data' => $data,
            'addressing' => $addressing,
            'recipient_email' => $email,
            'missing_required' => [],
            'missing_optional' => [],
            'extra' => 0,
        ];
    }

    /**
     * One document for several people: the group's first row fills the first
     * slot, its second row the second, and so on.
     *
     * Everyone is first addressed as the first signer — so that no step,
     * field or phone field is ever left holding an address a value column
     * wrote — and then each slot is routed to its own signer. A slot with
     * nobody for it gets an empty field: an optional step is skipped, a
     * required one is reported missing.
     *
     * @param array<string,mixed> $prefill sanitized, already merged value columns
     * @param list<array{email:?string,name?:?string,phone?:?string}> $signers in signing order
     * @return array{data:array<string,mixed>,addressing:array<int,array{name?:string,phone?:?string}>,recipient_email:?string,missing_required:list<int>,missing_optional:list<int>,extra:int}
     */
    public function grouped(array $prefill, array $signers): array
    {
        $signers = array_values($signers);
        $first = $signers[0] ?? ['email' => null, 'name' => null, 'phone' => null];
        $document = $this->ungrouped($prefill, $first['email'] ?? null, $first['phone'] ?? null, $first['name'] ?? null);

        $data = $document['data'];
        $addressing = $document['addressing'];
        $missingRequired = [];
        $missingOptional = [];
        // Recipient-mode steps go to the person in the recipient's slot; with
        // no such slot, a recipient copy goes to the first signer.
        $recipientEmail = $first['email'] ?? null;

        foreach ($this->slots as $slot) {
            if ($slot['mode'] === FormSigningStep::ASSIGNMENT_RECIPIENT) {
                $recipientEmail = $signers[$slot['index']]['email'] ?? null;
            }
            $signer = $signers[$slot['index']] ?? null;
            if ($slot['mode'] === FormSigningStep::ASSIGNMENT_FROM_FIELD) {
                $data[$slot['field_id']] = $signer['email'] ?? '';
            }

            foreach ($slot['steps'] as $step) {
                if (filled($step->assigned_phone_field_id)) {
                    if ($signer !== null && filled($signer['phone'] ?? null)) {
                        $data[$step->assigned_phone_field_id] = $signer['phone'];
                    } else {
                        unset($data[$step->assigned_phone_field_id]);
                    }
                }

                $override = $signer === null ? [] : $this->overrideFor($step, $signer);
                if ($override === []) {
                    unset($addressing[(int) $step->id]);
                } else {
                    $addressing[(int) $step->id] = $override;
                }
            }

            if ($signer === null) {
                if ($slot['required']) {
                    $missingRequired[] = $slot['index'];
                } else {
                    $missingOptional[] = $slot['index'];
                }
            }
        }

        return [
            'data' => $data,
            'addressing' => $addressing,
            'recipient_email' => $recipientEmail,
            'missing_required' => $missingRequired,
            'missing_optional' => $missingOptional,
            'extra' => max(0, count($signers) - count($this->slots)),
        ];
    }

    /** A step that goes to whoever the document is for, rather than to a fixed address. */
    private function isSignerAddressed(FormSigningStep $step): bool
    {
        return in_array($step->assignment_mode, [
            FormSigningStep::ASSIGNMENT_FROM_FIELD,
            FormSigningStep::ASSIGNMENT_RECIPIENT,
        ], true);
    }

    /**
     * The signer's own name and number, for a step that goes to them.
     *
     * A step that reads a phone field is told outright — the signer's number,
     * or explicitly none — so a field another signer's number landed in can
     * never be texted on this signer's behalf. A step texting a fixed number
     * keeps it: that number is the owner's configuration, not something a
     * sheet supplied.
     *
     * @param array{email?:?string,name?:?string,phone?:?string} $signer
     * @return array{name?:string,phone?:?string}
     */
    private function overrideFor(FormSigningStep $step, array $signer): array
    {
        $override = [];
        $name = trim((string) ($signer['name'] ?? ''));
        if ($name !== '') {
            $override['name'] = $name;
        }

        $phone = $signer['phone'] ?? null;
        if ($step->usesPhone() && ! filled($step->assigned_phone_field_id)) {
            return $override;
        }
        if (filled($phone)) {
            $override['phone'] = (string) $phone;
        } elseif (filled($step->assigned_phone_field_id)) {
            $override['phone'] = null;
        }

        return $override;
    }
}
