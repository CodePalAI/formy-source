<?php

namespace App\Service\Forms;

use Stevebauman\Purify\Facades\Purify;

/**
 * Owner-written rich text in a form definition, purified for display: the
 * description, each field's help, text block content, and repeater fields'
 * help. Applied when the form is read for the public page or a PDF, so text
 * stored before purification on save existed is cleaned too.
 */
final class FormRichTextPurifier
{
    public static function purify(array $form): array
    {
        if (is_string($form['description'] ?? null) && $form['description'] !== '') {
            $form['description'] = Purify::clean($form['description']);
        }
        if (is_array($form['properties'] ?? null)) {
            $form['properties'] = array_map(fn ($property) => self::purifyProperty($property), $form['properties']);
        }

        return $form;
    }

    private static function purifyProperty(mixed $property): mixed
    {
        if (!is_array($property)) {
            return $property;
        }
        if (is_string($property['help'] ?? null) && $property['help'] !== '') {
            $property['help'] = Purify::clean($property['help']);
        }
        if (($property['type'] ?? null) === 'nf-text' && is_string($property['content'] ?? null)) {
            $property['content'] = Purify::clean($property['content']);
        }
        if (is_array($property['repeater']['fields'] ?? null)) {
            $property['repeater']['fields'] = array_map(fn ($child) => self::purifyProperty($child), $property['repeater']['fields']);
        }

        return $property;
    }
}
