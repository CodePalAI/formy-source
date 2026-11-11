<?php

return [
    'invalid_pdf' => 'Use an unencrypted PDF without existing digital signatures or interactive fields, up to 10 MiB and 30 pages.',
    'unavailable' => 'Document PDF processing is unavailable. Please try again later or contact the form owner.',
    'changed' => 'The document or its fields changed. Reload the form and review the current document before continuing.',
    'outside_page' => 'Place the entire field inside its PDF page.',
    'missing' => 'The original PDF is unavailable.',
    'integrity_failed' => 'The original PDF does not match the saved document. Signing cannot continue.',
    'classic_required' => 'PDF-backed forms use the classic layout.',
    'mapping_invalid' => 'Remove or update the PDF placements before deleting, hiding, or changing their fields.',
    'consent_required' => 'Accept electronic signing before submitting a signed document.',
    'image_signature_required' => 'Use a drawn signature or a PNG/JPEG signature image for this document.',
];
