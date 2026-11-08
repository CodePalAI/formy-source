<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Service\Forms\Computed\ComputedDisplay;
use App\Service\Storage\FilenameUrlEncoder;
use Carbon\Carbon;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;
use Stevebauman\Purify\Facades\Purify;

class FormSubmissionFormatter
{
    /**
     * If true, creates html <a> links for emails and urls
     *
     * @var bool
     */
    private $createLinks = false;

    /**
     * If true, serialize arrays
     *
     * @var bool
     */
    private $outputStringsOnly = false;

    private $showHiddenFields = false;

    private $setEmptyForNoValue = false;

    private $showRemovedFields = false;

    private $useSignedUrlForFiles = false;

    /**
     * If true, values whose internal order the bidi algorithm would reverse
     * (dates with a time, date ranges) are wrapped in an LTR isolate.
     *
     * Off by default: exports, spreadsheets and webhook payloads are data, not
     * display, and must not carry control characters. Notification emails and
     * chat integrations opt in.
     */
    private $isolateRtlUnsafeValues = false;

    private ?Carbon $signedFileUrlExpiration = null;

    private ?ExternalLinkSanitizer $linkSanitizer = null;

    /**
     * Logic resolver needs an array id => value, so we create it here
     */
    private $idFormData = null;

    /**
     * The group definitions a response was collected under.
     *
     * A group answer is keyed by child field id, so it cannot be read without
     * the definition that named those ids - and reading it against today's
     * definition relabels a March response with a column added in July. Every
     * caller that has the submission should pass its `meta`; callers that do
     * not fall back to the live form, which is a guess but a better one than a
     * bare id.
     */
    private ?array $submissionMeta = null;

    public function __construct(private Form $form, private array $formData)
    {
        $this->initIdFormData();
    }

    public function withSubmissionMeta(?array $meta): self
    {
        $this->submissionMeta = $meta;

        return $this;
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    private function repeaterFields(array $field): array
    {
        return RepeaterSnapshot::fieldsFor($this->submissionMeta, (string) ($field['id'] ?? ''), $field);
    }

    public function createLinks()
    {
        $this->createLinks = true;

        return $this;
    }

    public function showHiddenFields()
    {
        $this->showHiddenFields = true;

        return $this;
    }

    public function outputStringsOnly()
    {
        $this->outputStringsOnly = true;

        return $this;
    }

    /**
     * Opt in to LTR isolation for values the bidi algorithm would otherwise
     * reverse. Call this for surfaces a human reads (emails, chat), never for
     * exports or webhook payloads.
     */
    public function isolateRtlUnsafeValues()
    {
        $this->isolateRtlUnsafeValues = true;

        return $this;
    }

    public function setEmptyForNoValue()
    {
        $this->setEmptyForNoValue = true;

        return $this;
    }

    public function showRemovedFields()
    {
        $this->showRemovedFields = true;

        return $this;
    }

    public function useSignedUrlForFiles(?Carbon $expiresAt = null)
    {
        $this->useSignedUrlForFiles = true;
        $this->signedFileUrlExpiration = $expiresAt ?? app(ExternalSubmissionFileLinkPolicy::class)
            ->expiresAt($this->form->workspace);

        return $this;
    }

    public function getMatrixString(array $val): string
    {
        $parts = [];
        foreach ($val as $key => $value) {
            if ($key !== null && $value !== null) {
                $parts[] = "$key: $value";
            }
        }
        return implode(' | ', $parts);
    }

    /**
     * Return a nice "FieldName": "Field Response" array
     * - If createLink enabled, returns html link for emails and links
     * Used for CSV exports
     */
    public function getCleanKeyValue()
    {
        $data = $this->formData;

        $fields = collect($this->form->properties);
        $removeFields = collect($this->form->removed_properties)->map(function ($field) {
            return [
                ...$field,
                'removed' => true,
            ];
        });
        if ($this->showRemovedFields) {
            $fields = $fields->merge($removeFields);
        }
        $fields = $fields->filter(function ($field) {
            return !Str::of($field['type'])->startsWith('nf-');
        })->values();

        $returnArray = [];
        foreach ($fields as $field) {

            if ($field['removed'] ?? false) {
                $field['name'] = $field['name'] . ' (נמחק)';
            }

            // Add ID to avoid name clashes
            $field['name'] = $field['name'] . ' (' . Str::of($field['id']) . ')';

            // If not present skip
            if (!isset($data[$field['id']])) {
                if ($this->setEmptyForNoValue) {
                    $returnArray[$field['name']] = '';
                }

                continue;
            }

            // If hide hidden fields
            if (!$this->showHiddenFields) {
                if (FormLogicPropertyResolver::isHidden($field, $this->idFormData ?? [])) {
                    continue;
                }
            }

            // A `url` field with `file_upload` collects a file, not a link: its
            // answer is a stored file name. This branch runs first, so it has to
            // stand aside or it renders the bare name as the href.
            if ($this->createLinks && $field['type'] == 'url' && !SubmissionFilePathService::carriesUploads($field)) {
                // Routed through the same sanitizer as getFieldsWithValue()
                // rather than interpolated raw. No caller enables createLinks on
                // this method today, which is precisely why the unescaped
                // version survived here: a future caller would have inherited an
                // HTML-injection sink that the other method had already closed.
                $returnArray[$field['name']] = $this->formatUrlLink($data[$field['id']]);
            } elseif ($this->createLinks && $field['type'] == 'email') {
                $returnArray[$field['name']] = $this->formatEmailLink($data[$field['id']]);
            } elseif ($field['type'] == 'multi_select') {
                $val = $data[$field['id']];
                if ($this->outputStringsOnly && is_array($val)) {
                    $returnArray[$field['name']] = $this->implodeCsvSafe($val);
                } else {
                    $returnArray[$field['name']] = $val;
                }
            } elseif ($field['type'] == 'matrix' && is_array($data[$field['id']])) {
                $returnArray[$field['name']] = $this->getMatrixString($data[$field['id']]);
            } elseif (RepeaterSchema::isRepeater($field)) {
                // A list of objects has no generic string form: the fallback
                // branch below would join the bare values and lose which
                // amount belonged to which category.
                $value = $data[$field['id']];
                $returnArray[$field['name']] = is_array($value)
                    ? RepeaterDisplay::line($value, $this->repeaterFields($field))
                    : '';
            } elseif (ComputedDisplay::shouldHumanize($field)) {
                // Time-difference values are stored as signed seconds, and a
                // number-mode value may be wrapped by the author's display
                // template; an export of `12600` or a bare `120` is not the
                // answer the form showed.
                $returnArray[$field['name']] = ComputedDisplay::text($field, $data[$field['id']], $this->formLocale());
            } elseif (SubmissionFilePathService::carriesUploads($field)) {
                if ($this->outputStringsOnly) {
                    $formId = $this->form->id;
                    $returnArray[$field['name']] = implode(
                        ', ',
                        collect($data[$field['id']])->filter(function ($file) {
                            return !is_null($file) && !empty($file);
                        })->map(function ($file) use ($formId) {
                            return $this->getFileUrl($formId, $file);
                        })->toArray()
                    );
                } else {
                    $formId = $this->form->id;
                    $returnArray[$field['name']] = collect($data[$field['id']])->map(function ($file) use ($formId) {
                        return [
                            'file_url' => $this->getFileUrl($formId, $file),
                            'file_name' => $file,
                        ];
                    });
                }
            } else {
                if (is_array($data[$field['id']]) && $this->outputStringsOnly) {
                    $data[$field['id']] = $this->implodeCsvSafe($data[$field['id']]);
                }
                $returnArray[$field['name']] = $data[$field['id']];
            }
        }

        return $returnArray;
    }

    /**
     * Return a list of fields, with a filled value attribute.
     * Used for humans.
     */
    public function getFieldsWithValue()
    {
        $data = $this->formData;
        $fields = $this->form->properties;
        $transformedFields = [];
        foreach ($fields as $field) {
            if (!isset($field['id']) || !isset($data[$field['id']])) {
                continue;
            }

            // If hide hidden fields
            if (!$this->showHiddenFields) {
                if (FormLogicPropertyResolver::isHidden($field, $this->idFormData)) {
                    continue;
                }
            }

            // As in getCleanKeyValue(): an upload-carrying url field holds a
            // stored file name, so the plain-link branch must not claim it.
            if ($this->createLinks && $field['type'] == 'url' && !SubmissionFilePathService::carriesUploads($field)) {
                $field['value'] = $this->formatUrlLink($data[$field['id']]);
                $field['value_is_html'] = true;
            } elseif ($this->createLinks && $field['type'] == 'email') {
                $field['value'] = $this->formatEmailLink($data[$field['id']]);
                $field['value_is_html'] = true;
            } elseif ($field['type'] == 'checkbox') {
                $field['value'] = $data[$field['id']] ? trans('validation.yes') : trans('validation.no');
            } elseif ($field['type'] == 'date') {
                if (is_array($data[$field['id']])) {
                    // Each endpoint is isolated on its own rather than the pair
                    // as a whole: that keeps every date internally left-to-right
                    // while the phrase itself still reads right-to-left, so a
                    // Hebrew reader meets the start date first. Mirrors
                    // `client/components/open/tables/components/OpenDate.vue`.
                    $field['value'] = isset($data[$field['id']][1])
                        ? $this->isolateDateValue($this->formatDateValue($data[$field['id']][0], $field))
                            . ' - ' . $this->isolateDateValue($this->formatDateValue($data[$field['id']][1], $field))
                        : $this->isolateDateValue($this->formatDateValue($data[$field['id']][0], $field));
                } else {
                    $field['value'] = $this->isolateDateValue($this->formatDateValue($data[$field['id']], $field));
                }
            } elseif ($field['type'] == 'multi_select') {
                $val = $data[$field['id']];
                if ($this->outputStringsOnly) {
                    $field['value'] = $this->implodeCsvSafe(
                        $val,
                        $this->isolateRtlUnsafeValues ? ', ' : ','
                    );
                } else {
                    $field['value'] = $val;
                }
            } elseif ($field['type'] == 'matrix') {
                $field['value'] = str_replace(' | ', "\n", $this->getMatrixString($data[$field['id']]));
            } elseif (RepeaterSchema::isRepeater($field)) {
                // This method feeds webhooks as well as email and chat.
                // Flattening unconditionally would hand an automation a
                // pre-joined string in place of the list it needs, so the
                // machine-readable array survives wherever strings were not
                // explicitly asked for - and it travels with enough child
                // schema for the receiver to know what the keys mean.
                $value = is_array($data[$field['id']]) ? $data[$field['id']] : [];
                $childFields = $this->repeaterFields($field);

                if ($this->outputStringsOnly) {
                    $field['value'] = RepeaterDisplay::block($value, $childFields);
                } else {
                    $field['value'] = RepeaterDisplay::normalize($value);
                    $field['repeater_schema'] = RepeaterDisplay::schema($childFields);
                }
            } elseif (ComputedDisplay::shouldHumanize($field)) {
                $field['value'] = ComputedDisplay::text($field, $data[$field['id']], $this->formLocale());
            } elseif ($field['type'] == 'rich_text') {
                $value = $data[$field['id']];
                $field['value'] = is_string($value) && $value !== '' ? Purify::clean($value) : $value;
                $field['value_is_html'] = true;
            } elseif (SubmissionFilePathService::carriesUploads($field)) {
                if ($this->outputStringsOnly) {
                    $formId = $this->form->id;
                    $files = collect($data[$field['id']])->map(function ($file) use ($formId) {
                        return $this->getFileUrl($formId, $file);
                    })->toArray();
                    if ($this->createLinks) {
                        $field['value'] = implode(', ', collect($files)->map(function ($file) {
                            return $this->isolateLinkValue($this->buildSafeHtmlLink($file, $file));
                        })->toArray());
                        $field['value_is_html'] = true;
                    } else {
                        $field['value'] = implode(', ', $files);
                    }
                    $field['email_data'] = collect($data[$field['id']])->map(function ($file) use ($formId) {
                        $splitText = explode('.', $file);
                        $encodedFilename = FilenameUrlEncoder::encode($file);

                        return [
                            'unsigned_url' => route('open.forms.submissions.file', [$formId, $encodedFilename]),
                            'signed_url' => $this->getFileUrl($formId, $file),
                            // The stored name, needed by anything that has to
                            // reach the bytes rather than link to them — see
                            // SubmissionImageEmbedder. Kept separate from
                            // `label`, which is truncated for display.
                            'file_name' => $file,
                            'label' => Str::limit($file, 20, '[...].' . end($splitText)),
                        ];
                    })->toArray();
                } else {
                    $formId = $this->form->id;
                    $field['value'] = collect($data[$field['id']])->map(function ($file) use ($formId) {
                        return [
                            'file_url' => $this->getFileUrl($formId, $file),
                            'file_name' => $file,
                        ];
                    });
                }
            } else {
                if (is_array($data[$field['id']]) && $this->outputStringsOnly) {
                    $field['value'] = $this->implodeCsvSafe(
                        $data[$field['id']],
                        $this->isolateRtlUnsafeValues ? ', ' : ','
                    );
                } else {
                    $field['value'] = $data[$field['id']];
                }
            }

            if (empty($field['value_is_html'])) {
                $field['value'] = $this->isolatePlainDisplayValue($field['value']);
            }

            if ($this->createLinks && empty($field['value_is_html'])) {
                $field['value'] = $this->escapeHtmlValue($field['value']);
                // The value is escaped HTML from here on. Without this flag the
                // mail view falls into its `{{ }}` branch and escapes it a second
                // time, so Hebrew gershayim (צה"ל) and ampersands reach the
                // recipient as entity soup.
                $field['value_is_html'] = true;
            }

            $transformedFields[] = $field;
        }

        return $transformedFields;
    }

    /**
     * The form's authored language, used to pick plural forms for durations.
     * Formy is Hebrew-first, so an unset language means Hebrew.
     */
    private function formLocale(): string
    {
        $language = $this->form->language ?? null;

        return is_string($language) && $language !== '' ? $language : 'he';
    }

    /**
     * Wraps a formatted date in an LTR isolate when the consumer asked for it.
     * `DD/MM/YYYY HH:mm` is two numeric runs joined by a neutral space, so an
     * RTL surface would otherwise print the time before the date.
     */
    private function isolateDateValue(string $formatted): string
    {
        return $this->isolateRtlUnsafeValues ? BidiIsolate::ltr($formatted) : $formatted;
    }

    private function formatDateValue(mixed $value, array $field): string
    {
        if (! empty($field['time_only'])) {
            return $this->formatTimeOnlyValue($value, $field);
        }

        // Formy renders one date order, day-month-year, for everyone. The
        // editor used to offer an American alternative; forms authored then can
        // still carry `date_format: 'MM-dd-yyyy'`, and that value is ignored
        // rather than migrated. Keep this in step with the client's
        // `lib/forms/date-format.js`.
        $datePattern = 'DD/MM/YYYY';

        if (! empty($field['with_time'])) {
            $datePattern .= (string) ($field['time_format'] ?? '24') === '24'
                ? ' HH:mm'
                : ' hh:mm A';
        }

        // A date field is not a guarantee that a date is stored in it. A field
        // switched from text to date keeps the answers it already had, and an
        // API submission sends whatever it sends. Carbon throws on those, and
        // this formatter sits under every notification email, every
        // integration and every export — so one unreadable answer took the
        // whole delivery down rather than one line of it.
        //
        // Showing what is actually stored beats showing nothing: whoever has
        // to fix the answer can see it. `formatTimeOnlyValue` below already
        // works this way.
        try {
            return (new Carbon($value))->locale('he')->isoFormat($datePattern);
        } catch (\Throwable) {
            return is_scalar($value) ? (string) $value : '';
        }
    }

    /**
     * "Hours only" date fields store a bare 24h `HH:mm` string — there is no
     * date to render, so format the clock value directly instead of letting
     * Carbon graft an arbitrary date onto it.
     */
    private function formatTimeOnlyValue(mixed $value, array $field): string
    {
        if (! is_string($value) || ! preg_match('/^(\d{1,2}):(\d{2})/', trim($value), $matches)) {
            return '';
        }

        $hours = (int) $matches[1];
        $minutes = (int) $matches[2];
        if ($hours > 23 || $minutes > 59) {
            return '';
        }

        $timePattern = (string) ($field['time_format'] ?? '24') === '24'
            ? 'HH:mm'
            : 'hh:mm A';

        return Carbon::today()->setTime($hours, $minutes)->locale('he')->isoFormat($timePattern);
    }

    /**
     * Renders a submitted URL as a link when — and only when — it is safe to
     * click. `ExternalLinkSanitizer` owns that judgement; anything it refuses
     * still reaches the reader, as escaped plain text, so the owner can see
     * exactly what was submitted instead of the value silently disappearing.
     *
     * The href and the label are always the same sanitized string. Rendering a
     * label that differs from the destination is the whole mechanism behind a
     * look-alike link, so the two must not be allowed to drift apart.
     */
    private function formatUrlLink(mixed $value): string
    {
        $url = $this->linkSanitizer()->url($value);

        if ($url === null) {
            return $this->isolateLinkValue($this->escapeHtmlValue($value));
        }

        return $this->isolateLinkValue($this->buildSafeHtmlLink($url, $url));
    }

    private function formatEmailLink(mixed $value): string
    {
        $email = $this->linkSanitizer()->email($value);

        if ($email === null) {
            return $this->isolateLinkValue($this->escapeHtmlValue($value));
        }

        $separator = strrpos($email, '@');
        if ($separator === false) {
            return $this->isolateLinkValue($this->escapeHtmlValue($value));
        }

        $mailto = 'mailto:'
            . rawurlencode(substr($email, 0, $separator))
            . '@'
            . rawurlencode(substr($email, $separator + 1));

        return $this->isolateLinkValue($this->buildSafeHtmlLink($mailto, $email));
    }

    private function linkSanitizer(): ExternalLinkSanitizer
    {
        return $this->linkSanitizer ??= new ExternalLinkSanitizer();
    }

    /**
     * Pins a link to left-to-right layout on surfaces a human reads.
     *
     * A URL or address is a Latin run that, in Formy, almost always sits inside
     * a Hebrew sentence. Under an RTL base direction the bidi algorithm moves
     * the neutral characters around it — trailing punctuation jumps to the
     * front, and a mixed-script link such as `https://example.co.il/טופס` has
     * its two halves swapped — so the reader is shown an address that is not
     * the one they would copy. Isolating pins the internal order without
     * changing the direction of the surrounding text.
     *
     * Only applied when the consumer opted in via `isolateRtlUnsafeValues()`:
     * exports and webhook payloads are data and must stay free of control
     * characters.
     */
    private function isolateLinkValue(string $markup): string
    {
        return $this->isolateRtlUnsafeValues ? BidiIsolate::ltr($markup) : $markup;
    }

    /**
     * Gives a plain submitted value its own direction when the surrounding
     * surface is RTL. The first strong letter decides, like HTML `dir="auto"`;
     * digit-only values are LTR so phone numbers, signed numbers and IDs keep
     * their punctuation in place. Values already isolated by a type-specific
     * formatter are left alone.
     */
    private function isolatePlainDisplayValue(mixed $value): mixed
    {
        if (! $this->isolateRtlUnsafeValues || (! is_scalar($value) && $value !== null)) {
            return $value;
        }

        $text = (string) ($value ?? '');
        if ($text === '' || str_starts_with($text, BidiIsolate::LRI)) {
            return $text;
        }

        $hasStrongLetter = preg_match('/\p{L}/u', $text, $matches) === 1;
        if ($hasStrongLetter) {
            $firstStrongLetter = $matches[0];
            $isRtl = preg_match('/[\x{0590}-\x{08FF}]/u', $firstStrongLetter) === 1;

            return $isRtl ? $text : BidiIsolate::ltr($text);
        }

        return preg_match('/\p{N}/u', $text) === 1 ? BidiIsolate::ltr($text) : $text;
    }

    /**
     * The `rel` matters even though this HTML only ever reaches an email body:
     * webmail renders that body in a browser. Without `noreferrer` a link a
     * respondent submitted leaks the reader's webmail URL — which carries the
     * message id — to whatever host they typed, and without `noopener` a client
     * that opens links in a new tab hands that host a handle on the tab it came
     * from. `mailto:` has no such surface, so it is left alone rather than
     * decorated with an attribute that means nothing there.
     */
    private function buildSafeHtmlLink(string $href, string $label): string
    {
        $rel = str_starts_with($href, 'mailto:') ? '' : ' rel="noopener noreferrer"';

        return '<a href="' . e($href) . '"' . $rel . '>' . e($label) . '</a>';
    }

    private function escapeHtmlValue(mixed $value): string
    {
        if (is_array($value)) {
            $value = implode(', ', $value);
        } elseif (is_bool($value)) {
            $value = $value ? '1' : '0';
        } elseif ($value === null) {
            $value = '';
        }

        return e((string) $value);
    }

    private function initIdFormData()
    {
        $formProperties = collect($this->form->properties);
        foreach ($this->formData as $key => $value) {
            $property = $formProperties->first(function ($item) use ($key) {
                return $item['id'] == $key;
            });
            if ($property) {
                $this->idFormData[$property['id']] = $value;
            }
        }
        // Rules name a select option; an answer stored as the option's id
        // reads as its name, as it did when the response was checked and
        // stored, and as the PDF reads it.
        $this->idFormData = FormLogicPropertyResolver::withSelectOptionNames(
            is_array($this->form->properties) ? $this->form->properties : [],
            $this->idFormData ?? [],
        );
    }

    private function getFileUrl($formId, $file)
    {
        try {
            // Use base64url encoding to avoid URL encoding issues with special characters
            // See: https://github.com/OpnForm/OpnForm/issues/1024
            $encodedFilename = FilenameUrlEncoder::encode($file);

            return $this->useSignedUrlForFiles ? URL::temporaryPublicSignedRoute(
                'open.forms.submissions.file',
                $this->signedFileUrlExpiration,
                [$formId, $encodedFilename]
            ) : route('open.forms.submissions.file', [$formId, $encodedFilename]);
        } catch (\Exception $e) {
            throw $e;
            return null;
        }
    }

    /**
     * Escape a field value for CSV format
     * Wraps fields containing commas or quotes in double quotes
     * Escapes internal quotes by doubling them
     */
    private function escapeCsvField($field)
    {
        // Convert to string if not already
        $field = (string) $field;

        // If field contains comma, double quote, or newline, wrap in quotes
        if (strpos($field, ',') !== false || strpos($field, '"') !== false || strpos($field, "\n") !== false || strpos($field, "\r") !== false) {
            // Escape any existing double quotes by doubling them
            $field = str_replace('"', '""', $field);
            // Wrap the entire field in double quotes
            $field = '"' . $field . '"';
        }

        return $field;
    }

    /**
     * Join array values with commas, properly escaping CSV fields
     */
    private function implodeCsvSafe(array $values, string $delimiter = ','): string
    {
        return implode($delimiter, array_map([$this, 'escapeCsvField'], $values));
    }
}
