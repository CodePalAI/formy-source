<?php

declare(strict_types=1);

namespace App\Http\Controllers\Evidence;

use App\Http\Controllers\Controller;
use App\Models\Forms\Form;
use App\Services\Evidence\Admission\ProfileAdmission;
use Illuminate\Http\Request;

final class FormEvidenceAdmissionController extends Controller
{
    public function __invoke(Request $request, Form $form, ProfileAdmission $admission)
    {
        $this->authorize('view', $form);

        return response()->json($admission->evaluate($form)?->toArray() ?? [
            'profile' => 'standard',
            'availability' => null,
            'reasons' => [],
            'purpose' => (string) ($form->signing_document_type ?: 'general'),
            'purpose_group' => 'unlisted',
            'capacity' => (string) ($form->signing_signer_capacity ?: 'self'),
            'capacity_options' => ['self'],
            'opted_in' => false,
            'eligible_for_opt_in' => false,
            'custom_code' => ['css' => false, 'js' => false, 'blocks' => false],
        ]);
    }
}
