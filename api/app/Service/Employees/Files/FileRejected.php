<?php

namespace App\Service\Employees\Files;

use RuntimeException;

/**
 * An upload refused for a reason the uploader can fix: the controller answers
 * 422 with `trans('employees.docs.upload.{reason}')`.
 */
final class FileRejected extends RuntimeException
{
    public const TOO_LARGE = 'too_large';

    public const BAD_TYPE = 'bad_type';

    public const TOO_MANY_PAGES = 'too_many_pages';

    public const BAD_PAGE_IMAGE = 'bad_page_image';

    public const EMPTY = 'empty';

    public function __construct(public readonly string $reason, public readonly array $replace = [])
    {
        parent::__construct('Employee file rejected: ' . $reason);
    }

    public function userMessage(): string
    {
        return (string) trans('employees.docs.upload.' . $this->reason, $this->replace);
    }
}
