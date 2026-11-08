<?php

declare(strict_types=1);

namespace App\Services\Evidence\Core;

use DateTimeImmutable;
use DateTimeInterface;
use DateTimeZone;

final class EvidenceTime
{
    public static function format(DateTimeInterface $time): string
    {
        $utc = DateTimeImmutable::createFromInterface($time)->setTimezone(new DateTimeZone('UTC'));

        return $utc->format('Y-m-d\TH:i:s.v\Z');
    }

    public static function parse(string $value): DateTimeImmutable
    {
        if (preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/', $value) !== 1) {
            throw new EvidenceCoreException('schema', 'Invalid timestamp');
        }
        $date = DateTimeImmutable::createFromFormat('!Y-m-d\TH:i:s.v\Z', $value, new DateTimeZone('UTC'));
        $errors = DateTimeImmutable::getLastErrors();
        if ($date === false || (is_array($errors) && ($errors['warning_count'] > 0 || $errors['error_count'] > 0)) || self::format($date) !== $value) {
            throw new EvidenceCoreException('schema', 'Invalid timestamp');
        }

        return $date;
    }
}
