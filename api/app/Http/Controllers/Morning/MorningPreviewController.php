<?php

namespace App\Http\Controllers\Morning;

use App\Http\Controllers\Controller;
use App\Http\Requests\Integration\FormIntegrationsRequest;
use App\Integrations\Handlers\MorningIntegration;
use App\Models\Forms\Form;
use App\Service\Morning\Config\MorningIntegrationSettings;
use App\Service\Morning\MorningActivationGuard;
use App\Service\Morning\MorningAvailability;
use App\Service\Morning\MorningPreviewService;
use Illuminate\Http\Request;

/**
 * Renders what Morning would produce for a given configuration, so an admin
 * can approve it before anything permanent exists.
 *
 * Reuses FormIntegrationsRequest so the preview validates against exactly the
 * same rules as a save. Previewing a configuration the API would reject
 * teaches an admin nothing.
 */
class MorningPreviewController extends Controller
{
    public function __construct(
        private readonly MorningPreviewService $previews,
        private readonly MorningActivationGuard $guard,
    ) {
        $this->middleware('auth');
    }

    public function __invoke(FormIntegrationsRequest $request, Form $form)
    {
        $this->authorize('manageIntegrations', $form);
        MorningAvailability::assertAvailable($form->workspace);

        // Preview creates nothing, but it does search the customer's Morning
        // client list on their credentials, so it is gated with the rest of
        // the configuration flow rather than left at form-editor level.
        $this->guard->assertAdministrable($form);

        $envelope = MorningIntegration::formatData([
            'status' => $request->validated('status'),
            'integration_id' => $request->validated('integration_id'),
            'data' => $request->validated('data') ?? [],
            'logic' => $request->validated('logic') ?? [],
            'oauth_id' => $request->validated('oauth_id'),
        ]);

        $settings = MorningIntegrationSettings::fromArray($envelope['data'] ?? []);
        $connection = $this->guard->resolveConnection($form, $settings);

        $result = $this->previews->preview(
            $form,
            $settings,
            $connection,
            $this->resolveSample($request, $form),
        );

        return $result['ok']
            ? $this->success($result)
            : $this->error($result, 422);
    }

    /**
     * @return array<string, mixed>
     */
    private function resolveSample(Request $request, Form $form): array
    {
        $submissionId = $request->input('preview_submission_id');

        if ($submissionId !== null) {
            return $this->previews->sampleFromSubmission($form, (int) $submissionId);
        }

        $sample = $request->input('preview_values', []);

        return is_array($sample) ? $sample : [];
    }
}
