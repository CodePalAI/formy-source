<?php

namespace App\Service\Forms\Submissions;

use App\Models\Forms\Form;
use App\Service\Forms\SignatureDataUrl;
use App\Rules\CustomFieldValidationRule;
use App\Rules\InputMaskRule;
use App\Rules\MatrixValidationRule;
use App\Rules\NoPaymentCardNumberRule;
use App\Rules\RepeaterValidationRule;
use App\Rules\StorageFile;
use App\Rules\ValidPhoneInputRule;
use App\Rules\ValidUrl;
use App\Service\Forms\Computed\ComputedFieldResolver;
use App\Service\Forms\FormLogicConditionChecker;
use App\Service\Forms\FormLogicPropertyResolver;
use App\Service\Forms\FormLogicValueResolver;
use App\Service\Forms\FormPageReachability;
use App\Service\Forms\LogicHiddenAnswers;
use App\Service\Forms\PastAnswerSuggestions;
use App\Service\Forms\RepeaterSchema;
use App\Service\Payments\FormPaymentState;
use App\Service\Payments\PaymentBlock;
use App\Services\Signature\SignatureStamps;
use Closure;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Stevebauman\Purify\Facades\Purify;

final class SubmissionAnswerValidator
{
    /**
     * Answer types free-form enough to hold a payment card number.
     *
     * `signature` is deliberately absent: its value is a base64 image blob, not
     * prose. Every other type is either bounded (rating, scale, slider), chosen
     * from options (select), or already format-checked (email, url, date).
     *
     * A choice field is only bounded while it stays closed — see
     * {@see self::scansForCardNumber()}.
     */
    private const CARD_SCANNED_TYPES = ['text', 'rich_text', 'number'];

    /**
     * How long an answer typed into a choice field may be.
     *
     * Generous enough for the sentence these boxes actually collect, and short
     * enough that the field cannot be used as free storage.
     */
    private const FREE_CHOICE_ANSWER_MAX = 1000;

    protected array $requestRules = [];

    /** {@see self::formTakesPayments()}, resolved once. */
    private ?bool $formTakesPayments = null;

    /**
     * Fields a `set-value` rule is filling in on this submission.
     *
     * Resolved in `prepare`, read when the rules are built.
     */
    protected array $forcedFieldIds = [];

    /**
     * Fields on a page this submission was routed past.
     *
     * Resolved in `prepare`, read when the rules are built.
     */
    protected array $unreachedFieldIds = [];

    private ?bool $acceptsUploads = null;

    public function __construct(
        public readonly Form $form,
        private array $data,
        private readonly array $originalData = [],
        private readonly SubmissionAnswerMode $mode = SubmissionAnswerMode::Complete,
        // The stored response these answers replace, when they replace one.
        private readonly ?int $replacedSubmissionId = null,
        // An owner editing a response is shown every field and keeps every
        // answer, so the totals count every answer too.
        private readonly bool $ownerEdit = false,
        // The stamps signed over, when the caller has already taken them out
        // of the answers (the submission job does, before it checks them
        // again). Null reads them from the answers themselves.
        private readonly ?array $signatureStamps = null,
        // Whether a stamp under a signature is checked at all. Off where no
        // stamp can be sent: a page checked before the last one, an owner
        // changing a stored response, and rows a batch fill writes.
        private readonly bool $stampsApply = true,
    ) {
    }

    /** Each stamp entry, read once: field id => parsed entry or error code. */
    private ?array $stamps = null;

    public function validate(): array
    {
        $this->prepare();
        $validator = Validator::make($this->data, $this->rules(), $this->messages(), $this->attributes());
        $this->withValidator($validator);
        $validated = $validator->validate();

        return $this->mode === SubmissionAnswerMode::Partial ? $this->data : $validated;
    }

    public function all(): array
    {
        return $this->data;
    }

    private function toArray(): array
    {
        return $this->data;
    }

    private function input(string $key): mixed
    {
        return data_get($this->data, $key);
    }

    private function merge(array $data): void
    {
        $this->data = array_replace($this->data, $data);
    }


    /**
     * Get the validation rules that apply to the form.
     *
     * @return array
     */
    public function rules()
    {
        if ($this->isLegitimatePartialSubmission()) {
            $rules = $this->paymentCardRules();
            foreach ($this->form->properties as $property) {
                if (($property['type'] ?? null) === 'files'
                    || (($property['type'] ?? null) === 'url' && ($property['file_upload'] ?? false))) {
                    $rules[$property['id']] = ['nullable', 'array'];
                    $rules[$property['id'] . '.*'] = [StorageFile::forField($this->form, $property)];
                }

                // Same reasoning as the file and card rules above: this path
                // stores `all()`, so a draft is persisted with whatever shape
                // it arrived in. Structure only - an autosave mid-entry has
                // blank required cells and allocations that do not add up yet,
                // and refusing it would make autosave impossible.
                if (($property['type'] ?? null) === RepeaterSchema::TYPE) {
                    $rules[$property['id']] = [
                        'nullable',
                        new RepeaterValidationRule($property, false, $this->all(), true, $this->form->properties, $this->formTakesPayments()),
                    ];
                }
            }

            return $rules;
        }

        foreach ($this->form->properties as $property) {
            $rules = [];
            $propertyId = $property['id'];

            if (($property['type'] ?? null) === 'computed') {
                $this->requestRules[$propertyId] = ['nullable', 'numeric'];
                continue;
            }

            // A payment block is not a question. Whatever the browser sends
            // under its id is dropped: what a response owes is worked out on
            // the server (PaymentAmountResolver), never taken from the request.
            if (PaymentBlock::isProviderBlock($property)) {
                $this->requestRules[$propertyId] = ['exclude'];
                continue;
            }

            // `pdf_only` fields exist solely on the rendered/exported PDF (a
            // signature line, mailing instructions). The web form never renders
            // them — `useFieldState` treats them as hidden and drops `required`
            // — so the respondent has no way to supply a value. Marking such a
            // field `required` here would 422 on a field nobody can see and
            // make the form permanently unsubmittable, because the editor's
            // display-mode setter never clears the field's `required` flag.
            if (($property['pdf_display_mode'] ?? null) === 'pdf_only') {
                $this->requestRules[$propertyId] = ['nullable'];
                continue;
            }

            /*if (!$this->form->is_pro) {  // If not pro then not check logic
                $property['logic'] = false;
            }*/

            $data = $this->toArray();

            // User custom validation
            if (!(Str::of($property['type'])->startsWith('nf-')) && isset($property['validation'])) {
                $rules[] = (new CustomFieldValidationRule($property['validation'], $data, $this->form, $this->replacedSubmissionId));
            }

            // For get values instead of Id for select/multi select options
            $data = FormLogicPropertyResolver::withSelectOptionNames($this->form->properties, $data);
            // A field a rule is filling in is not a field the respondent is
            // being asked for. The browser locks it, so if the rule resolves
            // to nothing -- it copies from a question that was left blank --
            // there is no way to supply the value and `required` would 422 a
            // submission nobody can fix, exactly as it would on `pdf_only`
            // above. The rule owns the value either way; requiring the
            // respondent to produce one as well is asking for something they
            // cannot give.
            // An upload question on a plan without uploads is the same kind of
            // question: every upload is refused before it can be attached, so
            // `required` would turn a form the owner published into one that
            // can never be sent. The browser drops the uploader and says so.
            if (
                !in_array($propertyId, $this->forcedFieldIds, true) &&
                !in_array($propertyId, $this->unreachedFieldIds, true) &&
                !$this->uploadUnavailable($property) &&
                FormLogicPropertyResolver::isRequired($property, $data) &&
                !FormLogicPropertyResolver::isHidden($property, $data)
            ) {
                if ($property['type'] !== RepeaterSchema::TYPE) {
                    $rules[] = 'required';
                }

                if ($property['type'] == 'checkbox') {
                    // Required for checkboxes means true
                    $rules[] = 'accepted';
                } elseif ($property['type'] == 'rating') {
                    // For star rating, needs a minimum of 1 star
                    $rules[] = 'min:1';
                } elseif ($property['type'] == 'matrix') {
                    $rules[] = new MatrixValidationRule($property, true);
                } elseif ($property['type'] == RepeaterSchema::TYPE) {
                    $rules[] = new RepeaterValidationRule($property, true, $data, false, $this->form->properties, $this->formTakesPayments());
                }
            } else {
                $rules[] = 'nullable';
                if ($property['type'] == 'matrix') {
                    $rules[] = new MatrixValidationRule($property, false);
                }
                if ($property['type'] == RepeaterSchema::TYPE) {
                    $rules[] = new RepeaterValidationRule($property, false, $data, false, $this->form->properties, $this->formTakesPayments());
                }
            }

            if (in_array($property['type'], ['multi_select'])) {
                $rules[] = 'array';

                // Add min/max selection constraints for multi_select
                if (isset($property['min_selection']) && $property['min_selection'] > 0) {
                    $rules[] = 'min:' . $property['min_selection'];
                }
                if (isset($property['max_selection']) && $property['max_selection'] > 0) {
                    $rules[] = 'max:' . $property['max_selection'];
                }

                // The per-element rule below has to accept an unlisted value
                // once "other" is on, and it sees one element at a time — so
                // the only place the field's actual shape can be enforced is
                // here. The box offers exactly one free-text answer; without
                // this, a crafted submission could fill a choice field with any
                // number of strings that were never on offer.
                // Creation being on as well does not lift the cap. The two are
                // meant to be exclusive, but a form written before that was
                // enforced — or through a path that skips validation — can
                // carry both, and reading that as "creation wins" turned the
                // conflict into an uncapped write of arbitrary strings.
                if ($property['allow_other'] ?? false) {
                    $options = $this->getSelectPropertyOptions($property);

                    $rules[] = function ($attribute, $value, $fail) use ($options) {
                        $unlisted = collect(is_array($value) ? $value : [])
                            ->reject(fn ($answer) => in_array($answer, $options, true));

                        if ($unlisted->count() > 1) {
                            $fail('validation.in')->translate();
                        }
                    };
                }

                $this->requestRules[$propertyId . '.*'] = $this->getPropertyRules($property);
            } else {
                $rules = array_merge($rules, $this->getPropertyRules($property));
            }

            // Clause 1.6 of the Isracard hosting declaration is an attestation
            // that no cardholder data is stored. Payments run through Stripe
            // Elements, so the PAN never reaches this server through the
            // supported path — but nothing stopped a form owner from adding a
            // text field labelled "credit card", and every answer to it would
            // land in Postgres, notification email, the generated PDF and the
            // backups. Applied here rather than inside getPropertyRules() so
            // there is one list of scanned types, shared with the partial-
            // submission path below.
            if (self::scansForCardNumber($property)) {
                $rules[] = new NoPaymentCardNumberRule($this->formTakesPayments());
            }

            $this->requestRules[$propertyId] = $rules;
        }

        // Add rules for metadata fields
        $this->requestRules['completion_time'] = 'nullable|integer';
        $this->requestRules['submission_id'] = 'nullable|string';
        // Campaign attribution. Deliberately validated as structure only, with
        // no per-key allowlist or length rule: `SubmissionAttribution::sanitize()`
        // is the single authority on content. A malformed or stale campaign
        // parameter must never cost the respondent their submission — and it
        // otherwise would, the day we retire a parameter while browsers are
        // still serving a cached copy of the old client bundle.
        $this->requestRules['tracking_parameters'] = 'nullable|array';
        // Each entry is checked at its own signature field, where the signer
        // can see what to fix; see signatureStampRule().
        $this->requestRules['signature_stamps'] = 'nullable|array';

        return $this->requestRules;
    }

    /**
     * The stamp the signer put under a signature, checked at that field.
     *
     * Only a signature given in this request is held to it. A stored one sent
     * back unchanged keeps the stamp it was stored with, and an owner editing
     * a response never applies a stamp for the signer: a required stamp does
     * not block their edit, and a stamp they send is never stored.
     *
     * @param  array<string, mixed> $property
     */
    private function signatureStampRule(array $property): Closure
    {
        return function (string $attribute, mixed $value, Closure $fail) use ($property): void {
            if (!$this->checksStamps()) {
                return;
            }
            $mode = SignatureStamps::modeFor($this->form, $property);
            if ($mode === SignatureStamps::MODE_OFF || !is_string($value) || $value === '') {
                return;
            }
            if (!$this->stampFieldInPlay($property)) {
                return;
            }
            if ($this->isStoredSignature($value, $this->originalData[$property['id']] ?? null)) {
                return;
            }

            $stamp = $this->stampFor((string) $property['id']);
            if (is_string($stamp)) {
                $fail((string) trans('messages.form.signature_stamp.' . $stamp));

                return;
            }
            if ($stamp === null && $mode === SignatureStamps::MODE_REQUIRED) {
                $fail((string) trans('messages.form.signature_stamp.required'));
            }
        };
    }

    private function checksStamps(): bool
    {
        return $this->stampsApply && !$this->ownerEdit && !$this->isLegitimatePartialSubmission();
    }

    /**
     * A signature field the signer can see and reach. One hidden by logic or
     * on a page the answers skip is not being asked for, so its stamp is not
     * either, the same way `required` treats it; its answer is not kept.
     *
     * @param  array<string, mixed> $property
     */
    private function stampFieldInPlay(array $property): bool
    {
        $fieldId = (string) ($property['id'] ?? '');
        if ($fieldId === '' || in_array($fieldId, $this->unreachedFieldIds, true)) {
            return false;
        }
        $data = FormLogicPropertyResolver::withSelectOptionNames($this->form->properties, $this->toArray());

        return !FormLogicPropertyResolver::isHidden($property, $data);
    }

    /**
     * The parsed stamp entry for a field, an error code when the entry is
     * unusable, or null when the signer added none.
     */
    private function stampFor(string $fieldId): array|string|null
    {
        if ($this->stamps === null) {
            $raw = $this->signatureStamps ?? $this->input('signature_stamps');
            $this->stamps = [];
            foreach (is_array($raw) ? $raw : [] as $key => $entry) {
                if (!is_string($key) || $entry === null || $entry === []) {
                    continue;
                }
                try {
                    $this->stamps[$key] = SignatureStamps::parse($entry);
                } catch (\InvalidArgumentException $exception) {
                    $this->stamps[$key] = in_array($exception->getMessage(), ['too_large', 'missing_signature'], true)
                        ? $exception->getMessage()
                        : 'invalid';
                }
            }
        }

        return $this->stamps[$fieldId] ?? null;
    }

    /**
     * Whether a signature answer is the one already stored, sent back as it
     * was given out: its stored name, or the signed link it was served as.
     */
    private function isStoredSignature(string $value, mixed $original): bool
    {
        if (!is_string($original) || $original === '' || str_starts_with($value, 'data:')) {
            return false;
        }
        if ($value === $original) {
            return true;
        }
        $path = parse_url($value, PHP_URL_PATH);
        $name = is_string($path) ? basename($path) : $value;
        if (\App\Service\Storage\FilenameUrlEncoder::isEncoded($name)) {
            $name = \App\Service\Storage\FilenameUrlEncoder::decode($name);
        }

        return $name === $original;
    }

    public function isLegitimatePartialSubmission(): bool
    {
        return $this->mode === SubmissionAnswerMode::Partial;
    }

    /**
     * The only rules a partial submission is subject to.
     *
     * A partial submission is deliberately left unvalidated — the respondent is
     * mid-form, so required fields are missing by definition and enforcing them
     * would make autosave impossible. Payment-card and uploaded-file rules are
     * exceptions, because a partial answer is persisted like a finished one:
     * `PublicFormController::answer()` stores `$request->all()` on this path.
     * Returning no rules here would leave the hole the rule exists to close,
     * open to any form with partial submissions enabled.
     *
     * `nullable` rather than a type rule, so a half-typed answer is never
     * rejected for being the wrong shape — only for being a card number. This
     * does not change what is stored: the partial path reads `all()`, not
     * `validated()`.
     */
    /**
     * Whether this is an upload question on a form whose plan refuses uploads.
     *
     * @param  array<string, mixed> $property
     */
    private function uploadUnavailable(array $property): bool
    {
        $type = $property['type'] ?? null;
        if ($type !== 'files' && !($type === 'url' && ($property['file_upload'] ?? false))) {
            return false;
        }

        return !($this->acceptsUploads ??= $this->form->hasFeature('file_upload'));
    }

    /**
     * Checks an uploaded signature against the rule its storage will apply.
     *
     * A drawn signature arrives as a `data:` image. Any other value is an
     * uploaded file, and `StoreFormSubmissionJob::storeSignature()` stores it
     * under the same `StorageFile` rule as a `files` answer. Most submissions
     * are stored on the queue after the respondent has already been told it
     * arrived. If that rule refused there, the whole submission was lost and
     * nobody knew. In production, a respondent on a Free form uploaded a PDF of
     * their signature and the owner never received their answers. Refusing
     * here, while the respondent is still on the form, lets them draw it.
     *
     * @param  array<string, mixed> $property
     */
    private function signatureUploadRule(array $property): Closure
    {
        return function (string $attribute, mixed $value, Closure $fail) use ($property): void {
            if (!is_string($value) || !$value) {
                return;
            }
            // A drawn signature: a PNG or JPEG data URL of a sane size, and
            // nothing else. It is stored as a file on the owner's account, so
            // any other bytes would land there, and count against their
            // storage, named as a picture.
            if (str_starts_with($value, 'data:')) {
                if (SignatureDataUrl::decode($value) === null) {
                    $fail((string) trans('messages.form.signature_invalid'));
                }

                return;
            }

            $rule = StorageFile::forField($this->form, $property);
            if ($rule->passes($attribute, $value)) {
                return;
            }

            $fail(($this->acceptsUploads ??= $this->form->hasFeature('file_upload'))
                ? $rule->message()
                : (string) trans('messages.form.signature_upload_unavailable'));
        };
    }

    /**
     * Whether this field can hold prose, and so has to be scanned.
     *
     * A choice field is bounded only while it stays closed. Both settings that
     * open one — the "other" box, and letting a respondent add options — turn
     * it into a text field wearing a dropdown, and an answer to it is stored,
     * emailed, exported and backed up exactly like any other. Leaving them out
     * would let a card number through the one field type the scan skips on the
     * grounds that it could not contain one.
     *
     * @param  array<string, mixed> $property
     */
    private static function scansForCardNumber(array $property): bool
    {
        // A generated field holds a value this server produced, not one a
        // respondent typed, so there is no PAN for it to be carrying and no
        // behaviour for the rule to deter. Scanning it is all cost: a UUID is
        // hex written in hyphen-separated groups, which is exactly the shape
        // `contains()` reads as one digit run, and roughly one in ten thousand
        // of them opens with a 4 and reduces to sixteen digits that satisfy
        // Luhn. The submission is then refused — over a hidden field the
        // respondent cannot see, holding a value they did not enter, with a
        // message about credit cards that has nothing to do with anything they
        // did. On an edit, where the same generated value is sent back every
        // time, that refusal repeats for good and the submission can never be
        // updated again. Caught by `FormUpdateTest`, which generates a fresh
        // UUID per run and had until now drawn a lucky one.
        if (self::isGeneratedField($property)) {
            return false;
        }

        if (in_array($property['type'] ?? null, self::CARD_SCANNED_TYPES, true)) {
            return true;
        }

        if (!in_array($property['type'] ?? null, ['select', 'multi_select'], true)) {
            return false;
        }

        return ($property['allow_other'] ?? false) || ($property['allow_creation'] ?? false);
    }

    /**
     * A text field the platform fills in by itself.
     *
     * Mirrors `FormSubmissionProcessor::isGeneratedField()`; both describe the
     * same two settings, and both are keyed on `text` because that is the only
     * type the editor offers them on.
     *
     * @param  array<string, mixed> $property
     */
    private static function isGeneratedField(array $property): bool
    {
        if (($property['type'] ?? null) !== 'text') {
            return false;
        }

        return ($property['generates_uuid'] ?? false)
            || ($property['generates_auto_increment_id'] ?? false);
    }

    /**
     * Whether the form's own payment block can take the payment now, which is
     * the only time a refused card number can point the respondent at it. A
     * form whose block cannot take payments accepts no response at all, and the
     * dormant Stripe block is not a payment field.
     */
    private function formTakesPayments(): bool
    {
        return $this->formTakesPayments ??= FormPaymentState::for($this->form)?->isReady() === true;
    }

    private function paymentCardRules(): array
    {
        $rules = [];

        foreach ($this->form->properties as $property) {
            if (self::scansForCardNumber($property)) {
                $rules[$property['id']] = ['nullable', new NoPaymentCardNumberRule($this->formTakesPayments())];
            }
        }

        return $rules;
    }

    /**
     * Renames validated fields (because field names are ids)
     *
     * @return array
     */
    public function attributes()
    {
        $fields = [];
        foreach ($this->form->properties as $property) {
            $fields[$property['id']] = $property['name'];
        }

        return $fields;
    }

    /**
     * Get the validation messages that apply to the request.
     *
     * @return array
     */
    public function messages()
    {
        $messages = [];
        foreach ($this->form->properties as $property) {
            if ($property['type'] == 'date' && isset($property['date_range']) && $property['date_range']) {
                $messages[$property['id'] . '.0.required_with'] = __('validation.from_date_required');
                $messages[$property['id'] . '.1.required_with'] = __('validation.to_date_required');
                $messages[$property['id'] . '.0.before_or_equal'] = __('validation.from_date_before_or_equal');
            }
            if ($property['type'] == 'rating') {
                $messages[$property['id'] . '.min'] = __('validation.rating_min');
            }
            if ($property['type'] == 'number') {
                if (isset($property['min_value']) && is_numeric($property['min_value'])) {
                    $messages[$property['id'] . '.min'] = __('validation.number_min', ['min' => $property['min_value']]);
                }
                if (isset($property['max_value']) && is_numeric($property['max_value'])) {
                    $messages[$property['id'] . '.max'] = __('validation.number_max', ['max' => $property['max_value']]);
                }
            }
            if ($property['type'] == 'multi_select') {
                if (isset($property['min_selection']) && $property['min_selection'] > 0) {
                    $messages[$property['id'] . '.min'] = __('validation.select_min', ['min' => $property['min_selection']]);
                }
                if (isset($property['max_selection']) && $property['max_selection'] > 0) {
                    $messages[$property['id'] . '.max'] = __('validation.select_max', ['max' => $property['max_selection']]);
                }
            }
        }

        return $messages;
    }

    /**
     * Return validation rules for a given form property
     */
    private function getPropertyRules($property): array
    {
        switch ($property['type']) {
            case 'text':
                $textRules = ['string'];

                // Same reasoning as `min_value`/`max_value` on a number below:
                // the browser's `maxlength` is decorative from the server's
                // point of view, because a posted payload never passes through
                // it. An owner who caps a field at 200 characters is stating a
                // constraint about what they are willing to store, and it held
                // only for respondents using an unmodified, current client.
                // Measured before this: a field capped at 50 accepted 5,000.
                //
                // Laravel sizes a string with `mb_strlen`, so this counts
                // Hebrew characters rather than bytes. It also cannot reject an
                // answer the browser allowed: `maxlength` counts UTF-16 units,
                // which is never fewer than the code points counted here.
                //
                // `rich_text` is deliberately not covered. Its stored value is
                // HTML while the editor limits Quill's document length, so the
                // two count different things and a server rule written against
                // the markup would reject legitimate answers — which this
                // codebase treats as the worse failure.
                if (isset($property['max_char_limit']) && is_numeric($property['max_char_limit'])) {
                    $limit = (int) $property['max_char_limit'];
                    if ($limit > 0) {
                        $textRules[] = 'max:' . $limit;
                    }
                }

                if (config('formy.upstream_v2.input_masks', false) && empty($property['multi_lines']) && empty($property['secret_input']) && ! empty($property['input_mask'])) {
                    $textRules[] = new InputMaskRule($property['input_mask']);
                }

                return $textRules;
            case 'rich_text':
                return ['string'];
            case 'signature':
                return ['string', $this->signatureUploadRule($property), $this->signatureStampRule($property)];
            case 'number':
                // Bounds are optional, so each is added only when the author set
                // one. Applied here rather than left to the browser: the client
                // renders this field as `type="text"` (a number field has to
                // accept `-` and a decimal separator mid-typing), so `min`/`max`
                // attributes there are decorative and a posted payload never
                // passes through them at all.
                $numberRules = ['numeric'];
                if (isset($property['min_value']) && is_numeric($property['min_value'])) {
                    $numberRules[] = 'min:' . $property['min_value'];
                }
                if (isset($property['max_value']) && is_numeric($property['max_value'])) {
                    $numberRules[] = 'max:' . $property['max_value'];
                }

                return $numberRules;
            case 'rating':
            case 'scale':
            case 'slider':
                return ['numeric'];
            case 'select':
            case 'multi_select':
                // Both settings mean the same thing to validation — this field
                // accepts an answer that was never on the list. They differ
                // only in how the respondent gets to type it: `allow_creation`
                // adds it to the dropdown for the rest of the session, while
                // `allow_other` opens one box under a dedicated row. How many
                // unlisted answers a multi-select may carry is enforced on the
                // array itself, where the whole answer is visible.
                if (($property['allow_creation'] ?? false) || ($property['allow_other'] ?? false)) {
                    $withheld = $this->withheldOptionNames($property);

                    return [
                        // A choice field that accepts free text is still a
                        // choice field: nobody picks a 50KB answer off a list,
                        // and without a ceiling the box is an unbounded write
                        // into a column every export, email and spreadsheet row
                        // carries.
                        'string',
                        'max:' . self::FREE_CHOICE_ANSWER_MAX,
                        // "Anything goes" is only true of answers the field
                        // never offered. An option that exists but is currently
                        // withheld by its own conditions is not free text — it
                        // is the one answer this respondent was specifically
                        // not shown, and accepting it as typing would make
                        // option conditions decorative on exactly the fields
                        // that also accept typing.
                        function ($attribute, $value, $fail) use ($withheld) {
                            if (in_array($value, $withheld, true)) {
                                $fail('validation.in')->translate();
                            }
                        },
                    ];
                }

                $options = $this->getSelectPropertyOptions($property);

                return [function ($attribute, $value, $fail) use ($options) {
                    if (! in_array($value, $options, true)) {
                        $fail('validation.in')->translate();
                    }
                }];
            case 'checkbox':
                return ['boolean'];
            case 'url':
                if (isset($property['file_upload']) && $property['file_upload']) {
                    $this->requestRules[$property['id'] . '.*'] = [StorageFile::forField($this->form, $property)];

                    return ['array'];
                }

                return [new ValidUrl()];
            case 'files':
                $this->requestRules[$property['id'] . '.*'] = [StorageFile::forField($this->form, $property)];

                return ['array'];
            case 'email':
                return ['email:filter'];
            case 'date':
                if (! empty($property['time_only'])) {
                    return ['date_format:H:i'];
                }

                if (isset($property['date_range']) && $property['date_range']) {
                    $this->requestRules[$property['id'] . '.*'] = $this->getRulesForDate($property);
                    $this->requestRules[$property['id'] . '.0'] = ['required_with:' . $property['id'] . '.1', 'before_or_equal:' . $property['id'] . '.1'];
                    $this->requestRules[$property['id'] . '.1'] = ['required_with:' . $property['id'] . '.0'];

                    return ['array', 'min:2'];
                }

                return $this->getRulesForDate($property);
            case 'phone_number':
                if (isset($property['use_simple_text_input']) && $property['use_simple_text_input']) {
                    return ['string'];
                }

                return ['string', 'min:6', new ValidPhoneInputRule()];
            default:
                return [];
        }
    }

    private function getRulesForDate($property)
    {
        if (isset($property['disable_past_dates']) && $property['disable_past_dates']) {
            return ['date', 'after:yesterday'];
        } elseif (isset($property['disable_future_dates']) && $property['disable_future_dates']) {
            return ['date', 'before:tomorrow'];
        }

        return ['date'];
    }

    /**
     * The answers this field currently offers.
     *
     * An option may carry its own conditions — "only offer this town once the
     * northern region has been chosen" — and an option that is not on offer is
     * not an acceptable answer. Filtering here rather than at each call site is
     * what makes that hold for free: the allowlist below and the "other" limit
     * above both read this list, so neither can be talked past by a submission
     * naming an option the respondent was never shown.
     *
     * Evaluated with the same checker the client filters the list with, against
     * the answers as they arrived.
     */
    /**
     * Options this field defines but is not currently offering.
     *
     * The difference between "never an option" and "an option withheld from
     * this respondent". Only the first is free text.
     *
     * @return list<string>
     */
    private function withheldOptionNames($property): array
    {
        $type = $property['type'];

        if (!isset($property[$type]['options'])) {
            return [];
        }

        $defined = array_column($property[$type]['options'], 'name');

        return array_values(array_diff($defined, $this->getSelectPropertyOptions($property)));
    }

    private function getSelectPropertyOptions($property): array
    {
        $type = $property['type'];
        if (!isset($property[$type]['options'])) {
            return [];
        }

        $data = $this->toArray();

        // Suggestions are drawn from past answers and offered in the payload
        // the respondent received, but they are not in the stored options — so
        // an allowlist built from those alone rejects an answer this very form
        // put in front of them. Read from the same source that offered it.
        // The allowlist a submission is judged against, so it must be the whole
        // list even when that means waiting for a rebuild.
        $suggested = PastAnswerSuggestions::for($this->form, mustBeComplete: true)[$property['id']] ?? [];

        return collect($property[$type]['options'])
            ->filter(function ($option) use ($data) {
                $conditions = $option['conditions'] ?? null;

                // No conditions is every option in every form built before this
                // existed, and a half-written one is not a rule — the same
                // reading field-level logic takes.
                if (!FormLogicConditionChecker::hasCompleteConditions($conditions)) {
                    return true;
                }

                try {
                    return FormLogicConditionChecker::conditionsMet($conditions, $data);
                } catch (\Throwable) {
                    // A tree the checker cannot read is an authoring fault. It
                    // must not narrow the allowlist, or the field becomes
                    // unanswerable and every submission to it fails.
                    return true;
                }
            })
            ->pluck('name')
            ->merge($suggested)
            // Deliberately not deduplicated. `Collection::unique()` compares
            // loosely, so "100" and "100.00" — or "5" and " 5" — collapse into
            // one, and the survivor's twin becomes an answer the form still
            // offers and the server no longer accepts. Both consumers are
            // duplicate-safe: a strict `in_array` and an `array_diff`.
            ->values()
            ->all();
    }

    public function withValidator($validator): void
    {
        $validator->after(function ($validator) {
            $cells = 0;
            $bytes = 0;
            foreach (RepeaterSchema::repeatersIn($this->form->properties ?? []) as $group) {
                $value = $this->input($group['id']);
                if (!is_array($value)) {
                    continue;
                }
                $childCount = count(RepeaterSchema::childFields($group));
                $cells += array_sum(array_map(fn ($entry) => max($childCount, is_array($entry) ? count($entry) : 0), $value));
                $bytes += strlen(json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
                if ($cells > RepeaterSchema::MAX_CELLS_PER_SUBMISSION || $bytes > RepeaterSchema::MAX_BYTES_PER_SUBMISSION) {
                    $validator->errors()->add($group['id'], trans('validation.repeater.too_large', [
                        'name' => $group['name'] ?? trans('validation.property.unnamed_field'),
                    ]));
                    break;
                }
            }

            // A stamp placed with nothing signed over it. The field rule
            // never runs for an empty answer, so it is caught here.
            if ($this->checksStamps()) {
                foreach ($this->form->properties ?? [] as $property) {
                    $fieldId = (string) ($property['id'] ?? '');
                    $value = $this->input($fieldId);
                    if (($value === null || $value === '')
                        && $this->stampFor($fieldId) !== null
                        && SignatureStamps::modeFor($this->form, $property) !== SignatureStamps::MODE_OFF
                        && $this->stampFieldInPlay($property)
                        && !$validator->errors()->has($fieldId)) {
                        $validator->errors()->add($fieldId, (string) trans('messages.form.signature_stamp.missing_signature'));
                    }
                }
            }
        });
    }

    /**
     * A draft meets only the partial rules and is stored as sent (validate()
     * hands back its data), so a url answer could be "javascript:..." when its
     * owner reads it. A draft keeps only what the url rule of a finished
     * response accepts; the draft itself still saves.
     */
    private function isRefusedDraftUrlAnswer(array $property, mixed $value): bool
    {
        return $this->isLegitimatePartialSubmission()
            && ($property['type'] ?? null) === 'url'
            && !($property['file_upload'] ?? false)
            && $value !== null
            && !(is_string($value) && (new ValidUrl())->passes($property['id'], $value));
    }

    public function prepare(): array
    {
        // Formy: Hebrew-only product mode. The previous per-form `setLocale`
        // override has been removed; the runtime locale is locked by
        // `App\Http\Middleware\SetLocale`, so validation/notification text
        // always renders in Hebrew regardless of the form's persisted
        // `language` column.

        $receivedData = $this->toArray();
        $originalData = $this->originalRepeaterData();
        $mergeData = [];
        $countryCodeMapper = json_decode(file_get_contents(resource_path('data/country_code_mapper.json')), true);
        collect($this->form->properties)->each(function ($property) use ($countryCodeMapper, $receivedData, $originalData, &$mergeData) {
            $receivedValue = $receivedData[$property['id']] ?? null;

            if ($property['type'] === 'phone_number' && (!isset($property['use_simple_text_input']) || !$property['use_simple_text_input']) && $receivedValue && in_array($receivedValue, $countryCodeMapper)) {
                $mergeData[$property['id']] = null;
            }

            if ($property['type'] === 'rich_text' && $receivedValue) {
                $mergeData[$property['id']] = Purify::clean($receivedValue);
            }

            if ($property['type'] === 'matrix' && is_array($receivedValue)) {
                $mergeData[$property['id']] = array_intersect_key(
                    $receivedValue,
                    array_flip($property['rows'] ?? [])
                );
            }

            // Drop entries the respondent never filled in, before anything
            // downstream counts them. A group that opens with three blank
            // rows must not report three blank rows, and a "minimum 1 entry"
            // rule must not be satisfied by an empty one. Done here rather
            // than in the rule so storage, the projection and the export all
            // see the same compacted list the validator approved.
            if ($property['type'] === RepeaterSchema::TYPE && is_array($receivedValue)) {
                $originalEntries = $originalData[$property['id']] ?? [];
                $entries = RepeaterSchema::restoreArchivedEntries($property, $receivedValue, is_array($originalEntries) ? $originalEntries : []);
                $mergeData[$property['id']] = $this->compactRepeaterEntries($property, $entries);
            }

            if ($this->isLegitimatePartialSubmission() && is_string($receivedValue) && $receivedValue !== ''
                && (($property['type'] ?? null) === 'files'
                    || (($property['type'] ?? null) === 'url' && ($property['file_upload'] ?? false)))) {
                $mergeData[$property['id']] = [$receivedValue];
            }

            if ($this->isRefusedDraftUrlAnswer($property, $receivedValue)) {
                $mergeData[$property['id']] = null;
            }
        });

        $resolverInput = array_merge($receivedData, $mergeData);
        $sourceDefaults = \App\Service\Forms\RepeaterSourceDefaults::forProperties($this->form->properties ?? [], $resolverInput);
        $resolverInput = array_replace($resolverInput, $sourceDefaults);
        $mergeData = array_replace($mergeData, $sourceDefaults);

        // Computed fields are server-authoritative. Strip any client-supplied
        // values for computed properties before the resolver runs so a
        // tampered payload cannot poison comparators or downstream logic.
        $tamperedKeys = [];
        foreach ($this->form->properties as $property) {
            if (($property['type'] ?? null) !== 'computed') {
                continue;
            }
            $propertyId = $property['id'] ?? null;
            if ($propertyId === null) {
                continue;
            }
            if (array_key_exists($propertyId, $resolverInput)) {
                $tamperedKeys[] = $propertyId;
                unset($resolverInput[$propertyId]);
            }
            $mergeData[$propertyId] = null;
        }
        if (!empty($tamperedKeys)) {
            \Illuminate\Support\Facades\Log::info('computed.tamper.overwritten', [
                'form_id' => $this->form->id ?? null,
                'fields' => $tamperedKeys,
            ]);
        }

        $resolver = app(ComputedFieldResolver::class);
        // A respondent's totals leave out the answers their own path hid or
        // skipped, as their screen did, so a rule reading a total sees what
        // they saw.
        $computedValues = $this->ownerEdit
            ? $resolver->resolveForForm($this->form, $resolverInput)
            : LogicHiddenAnswers::computedValues($this->form, $resolverInput);
        if (!empty($computedValues)) {
            $mergeData = array_merge($mergeData, $computedValues);
        }
        $mergeData = array_replace(
            $mergeData,
            $resolver->resolveRepeaterValuesForForm($this->form, $resolverInput, $computedValues),
        );

        // What a rule writes is decided here, not in the browser. The client
        // fills these in as the respondent answers and locks the field, but a
        // payload can claim anything; re-running the rules against the
        // arriving answers means a tag or a routing value says the same thing
        // however the submission was made. Applied after computed values so a
        // condition may read one, and before the merge so validation sees the
        // value the form will actually store.
        $forcedValues = FormLogicValueResolver::resolve($this->form, array_replace($resolverInput, $mergeData));
        $this->forcedFieldIds = array_keys($forcedValues);
        $mergeData = array_replace($mergeData, $forcedValues);

        // A rule can write into a url field too, copying another answer or a
        // fixed value, and in a draft that value meets no url rule either.
        $propertiesById = collect($this->form->properties)->keyBy('id');
        foreach ($forcedValues as $fieldId => $forcedValue) {
            $property = $propertiesById->get($fieldId);
            if (is_array($property) && $this->isRefusedDraftUrlAnswer($property, $forcedValue)) {
                $mergeData[$fieldId] = null;
            }
        }

        // A page break can send a respondent past whole pages. Those questions
        // were never put, so they cannot be answered and must not be enforced.
        $this->unreachedFieldIds = FormPageReachability::unreachedPropertyIds(
            $this->form,
            array_replace($resolverInput, $mergeData),
        );

        foreach (RepeaterSchema::repeatersIn($this->form->properties ?? []) as $group) {
            if (is_array($mergeData[$group['id']] ?? null)) {
                $mergeData[$group['id']] = $this->compactRepeaterEntries($group, $mergeData[$group['id']]);
            }
        }

        $this->merge($mergeData);

        return $this->data;
    }

    private function originalRepeaterData(): array
    {
        return $this->originalData;
    }

    /**
     * Drop entries a respondent never filled in, preserving order.
     *
     * A group with `min_entries: 3` renders three rows the moment the form
     * opens. Counting those as answers would report three blank lines to the
     * owner's spreadsheet and would let a "required" group be satisfied by
     * touching nothing. Keys that match no configured child are left in place
     * rather than stripped, so the validator can refuse them and the
     * respondent hears about it, instead of a crafted payload being silently
     * cleaned into something that passes.
     */
    private function compactRepeaterEntries(array $property, array $entries): array
    {
        if (!array_is_list($entries)) {
            return $entries;
        }

        $kept = [];
        $knownIds = array_merge(
            array_column(RepeaterSchema::childFields($property), 'id'),
            RepeaterSchema::archivedChildIds($property),
        );
        foreach ($entries as $entry) {
            if (!is_array($entry) || (array_is_list($entry) && $entry !== [])) {
                $kept[] = $entry;
                continue;
            }
            if (array_diff(array_keys($entry), $knownIds) !== [] || !RepeaterSchema::entryIsEmpty($entry, $property)) {
                $kept[] = $entry;
            }
        }

        return $kept;
    }
}
