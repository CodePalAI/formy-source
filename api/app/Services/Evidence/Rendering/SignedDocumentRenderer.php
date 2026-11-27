<?php

namespace App\Services\Evidence\Rendering;

use App\Models\Evidence\EvidenceRequest;
use App\Services\Evidence\Processing\StagedObjectReader;
use App\Services\Pdf\PdfDriver;

final class SignedDocumentRenderer
{
    public function __construct(private readonly PdfDriver $pdf, private readonly StagedObjectReader $objects)
    {
    }

    public function render(EvidenceRequest $request): string
    {
        $request->loadMissing('objects');
        $approval = $this->objects->roleObject($request, 'approval_input');
        $definition = $this->objects->roleObject($request, 'definition');
        $consent = $this->objects->roleObject($request, 'consent_event');
        $direction = (string) data_get($approval, 'form.direction', data_get($definition, 'definition.direction', 'rtl'));

        $html = view('evidence.signed-document', [
            'request' => $request,
            'approval' => $approval,
            'definition' => $definition,
            'consent' => $consent,
            'signatureImages' => $this->signatureImages($request),
            'direction' => $direction === 'ltr' ? 'ltr' : 'rtl',
        ])->render();

        return $this->pdf->htmlToPdf($html);
    }

    private function signatureImages(EvidenceRequest $request): array
    {
        return $request->objects
            ->where('role', 'signature_image')
            ->mapWithKeys(function ($object) use ($request) {
                $bytes = $this->objects->bytes($request, $object);

                return [$object->digest => 'data:'.$object->media_type.';base64,'.base64_encode($bytes)];
            })
            ->all();
    }
}
