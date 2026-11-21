<?php

namespace App\Service\Forms\Submissions\Files;

enum SubmissionFileSourceKind: string
{
    case Upload = 'upload';
    case Temporary = 'temporary';
    case Signature = 'signature';
    case FormAsset = 'form_asset';
}
