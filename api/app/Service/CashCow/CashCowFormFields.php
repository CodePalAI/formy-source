<?php

namespace App\Service\CashCow;

use App\Models\Forms\Form;

/**
 * A form's answerable fields, as the CashCow pickers and mappings need them.
 *
 * Layout blocks (`nf-*`) are not questions and are left out. Fields that can
 * hold an answer but cannot take one from outside — a signature, an upload, a
 * payment — are listed, so the merchant sees the whole form, and marked as not
 * prefillable.
 */
final class CashCowFormFields
{
    private const NOT_PREFILLABLE = ['signature', 'files', 'payment', 'matrix', 'barcode'];

    /**
     * @return list<array{id:string,name:string,type:string,hidden:bool,disabled:bool,required:bool,prefillable:bool}>
     */
    public static function answerable(Form $form): array
    {
        $fields = [];

        foreach ((array) ($form->properties ?? []) as $property) {
            if (! is_array($property) || ! filled($property['id'] ?? null)) {
                continue;
            }

            $type = (string) ($property['type'] ?? '');

            if ($type === '' || str_starts_with($type, 'nf-')) {
                continue;
            }

            $fields[] = [
                'id' => (string) $property['id'],
                'name' => mb_substr(trim(strip_tags((string) ($property['name'] ?? ''))), 0, 190),
                'type' => $type,
                'hidden' => (bool) ($property['hidden'] ?? false),
                'disabled' => (bool) ($property['disabled'] ?? false),
                'required' => (bool) ($property['required'] ?? false),
                'prefillable' => ! in_array($type, self::NOT_PREFILLABLE, true),
            ];
        }

        return $fields;
    }

    public static function collectsSignature(Form $form): bool
    {
        foreach ((array) ($form->properties ?? []) as $property) {
            if (is_array($property) && ($property['type'] ?? null) === 'signature') {
                return true;
            }
        }

        return false;
    }
}
