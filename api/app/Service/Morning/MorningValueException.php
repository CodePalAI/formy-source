<?php

namespace App\Service\Morning;

use RuntimeException;

/**
 * A mapped submission value that cannot legally go on a document.
 *
 * Carries the field and a stable reason code rather than a prose message, so
 * the editor can render a precise Hebrew warning next to the offending
 * mapping and the issuance record can store something machine-readable.
 */
class MorningValueException extends RuntimeException
{
    public function __construct(
        public readonly string $field,
        public readonly string $reason,
    ) {
        parent::__construct(trans('messages.morning.value.' . $reason, [
            'field' => self::fieldLabel($field),
        ]));
    }

    /**
     * The field's name in the editor, falling back to the internal path.
     *
     * The fallback is the raw path on purpose: an unnamed field should read
     * awkwardly rather than vanish, because the message is the only thing that
     * says *which* mapping is at fault.
     */
    private static function fieldLabel(string $field): string
    {
        $key = 'messages.morning.field.' . $field;
        $label = trans($key);

        return is_string($label) && $label !== $key ? $label : $field;
    }

    public function toArray(): array
    {
        return [
            'field' => $this->field,
            'reason' => $this->reason,
            'message' => $this->getMessage(),
        ];
    }
}
