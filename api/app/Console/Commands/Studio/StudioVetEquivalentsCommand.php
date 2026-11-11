<?php

namespace App\Console\Commands\Studio;

use App\Models\Workspace;
use App\Service\Studio\StudioArabic;
use App\Service\Studio\StudioArabicLookup;
use App\Service\Studio\StudioEquivalents;
use App\Service\Studio\StudioQuery;
use App\Service\Studio\StudioTextAnalyzer;
use Illuminate\Console\Command;

/**
 * Switches how Document Studio's chat vets the Arabic of a Hebrew name that
 * the workspace's profile does not give it - the model's, or one remembered
 * - before it is a change's Arabic row or remembered, without a deploy:
 * `off` (not at all, as before), `trace` (the default: what it would refuse
 * is said in the turn's trace, nothing is refused) or `enforce`. `--try`
 * says what the vetting makes of Hebrew and Arabic pairs in a workspace's
 * library, as a change asked of the whole library would: it asks no model
 * and keeps nothing.
 *
 *   php artisan studio:vet-equivalents --status
 *   php artisan studio:vet-equivalents --off|--trace|--enforce
 *   php artisan studio:vet-equivalents --try=404 --pair="מינהל הגמלאות=>إدارة المخصصات" [--pair=…] [--json]
 */
class StudioVetEquivalentsCommand extends Command
{
    protected $signature = 'studio:vet-equivalents
        {--off : do not vet them, as before}
        {--trace : say in the turn\'s trace what would be refused, refusing nothing (the default)}
        {--enforce : refuse them}
        {--status : say how they are vetted}
        {--try= : a workspace id: say what the vetting makes of the --pair values in its library, keeping nothing}
        {--pair=* : «Hebrew name=>Arabic name»}
        {--json : with --try, as JSON}';

    protected $description = 'Switches how Document Studio\'s chat vets a name\'s Arabic that is not the profile\'s (off, trace - the default - or enforce), or tries it on pairs';

    public function handle(StudioArabicLookup $lookup, StudioQuery $query): int
    {
        if ($this->option('try') !== null) {
            return $this->trial($lookup, $query);
        }
        $modes = array_values(array_filter(StudioEquivalents::VETTING, fn (string $mode) => (bool) $this->option($mode)));
        if (count($modes) > 1) {
            $this->error('Choose one of --off, --trace and --enforce.');

            return self::FAILURE;
        }
        if ($modes !== []) {
            try {
                StudioEquivalents::vetTo($modes[0], 'artisan');
            } catch (\RuntimeException $exception) {
                $this->error($exception->getMessage());

                return self::FAILURE;
            }
        }

        $state = StudioEquivalents::vettingState();
        $this->line($state['enforced'] === null
            ? sprintf('vetting: the switch cannot be read - vetted as by default (%s)', $state['mode'])
            : sprintf('vetting: %s%s', $state['mode'], $state['at'] ? " (since {$state['at']})" : ' (never switched: the default)'));
        $this->line(match (true) {
            $state['enforced'] === null => 'kept pairs: the switch cannot be read, so none is read or kept',
            $state['enforced'] === 0 => 'kept pairs: as they always were (never switched into enforcing)',
            default => sprintf('kept pairs: v%d, kept since switching into enforcing for the %s time', $state['enforced'], match ($state['enforced']) {
                1 => 'first', 2 => 'second', 3 => 'third', default => $state['enforced'] . 'th',
            }),
        });
        $this->line(match ($state['mode']) {
            'off' => 'a name\'s Arabic from the model or from memory is taken where the library prints it, as before',
            'trace' => 'what the vetting would refuse is said in the turn\'s trace (equivalents_refused); nothing is refused',
            default => 'what the vetting refuses gets no Arabic row and is never remembered; one remembered before is forgotten',
        });

        return self::SUCCESS;
    }

    private function trial(StudioArabicLookup $lookup, StudioQuery $query): int
    {
        $workspace = Workspace::query()->find((int) $this->option('try'));
        $pairs = [];
        foreach ((array) $this->option('pair') as $given) {
            [$hebrew, $arabic] = array_pad(array_map(static fn (string $part) => StudioTextAnalyzer::canonical(trim($part)), explode('=>', (string) $given, 2)), 2, '');
            if (preg_match('/\p{Hebrew}/u', $hebrew) === 1 && StudioArabic::isArabic($arabic)) {
                $definite = preg_match('/^ה\p{Hebrew}{2}/u', $hebrew) === 1 && str_contains($hebrew, ' ');
                $pairs['p' . count($pairs)] = ['hebrew' => $hebrew, 'arabic' => $arabic, 'morphology' => $definite ? 'he_definite_np' : 'he_prefixes'];
            }
        }
        if ($workspace === null || $pairs === []) {
            $this->error($workspace === null ? 'No such workspace.' : 'Give at least one --pair="Hebrew name=>Arabic name".');

            return self::FAILURE;
        }

        // As a change asked of the whole library is vetted: the forms that print the Arabic, those that
        // print it beside the name, then how the bilingual forms print the two.
        $queries = [];
        foreach ($pairs as $key => $pair) {
            $arabic = ['type' => 'phrase', 'phrase' => $pair['arabic'], 'morphology' => StudioArabic::MORPHOLOGY];
            $queries["printed:{$key}"] = ['all' => [$arabic]];
            $queries["beside:{$key}"] = ['all' => [['type' => 'phrase', 'phrase' => $pair['hebrew'], 'morphology' => $pair['morphology']], $arabic]];
        }
        $found = $query->runMany($workspace->id, $queries);
        $library = $lookup->bilingualCounts($workspace->id, $pairs);
        $rows = [];
        foreach ($pairs as $key => $pair) {
            $claimed = $lookup->claimedInProfile($workspace->id, $pair['hebrew'], $pair['arabic']);
            $fromProfile = collect(StudioEquivalents::fromProfile($workspace->id, $pair['hebrew']))
                ->contains(static fn (array $given) => StudioArabic::fold($given['phrase']) === StudioArabic::fold($pair['arabic']));
            $printed = $found["printed:{$key}"]['count'];
            $beside = $found["beside:{$key}"]['count'];
            $rows[] = [
                'hebrew' => $pair['hebrew'],
                'arabic' => $pair['arabic'],
                'verdict' => match (true) {
                    $fromProfile => 'stands',
                    $claimed !== null => 'refused',
                    $printed === 0 => 'dropped',
                    $beside > 0 => 'stands',
                    StudioArabicLookup::neverBeside($library[$key]) => 'refused',
                    default => 'stands',
                },
                'why' => match (true) {
                    $fromProfile => 'profile',
                    $claimed !== null => 'claimed',
                    $printed === 0 => 'not_printed',
                    $beside > 0 => 'beside',
                    StudioArabicLookup::neverBeside($library[$key]) => 'not_beside',
                    default => 'nothing_tells',
                },
                'claimed_by' => $claimed['name'] ?? null,
                'printed' => $printed,
                'beside' => $beside,
                'library' => $library[$key],
            ];
        }

        $mode = StudioEquivalents::vetting();
        if ($this->option('json')) {
            $this->line((string) json_encode(['workspace_id' => $workspace->id, 'vetting' => $mode, 'pairs' => $rows], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));

            return self::SUCCESS;
        }
        $this->line(sprintf('workspace %d: as a change asked of its whole library would vet them; nothing is kept, the vetting stays %s', $workspace->id, $mode));
        foreach ($rows as $row) {
            $this->line(sprintf(
                '  %s → %s: %s - %s (the bilingual forms: %d together, the Arabic without the name in %d, the name without it in %d)',
                $row['hebrew'],
                $row['arabic'],
                $row['verdict'],
                match ($row['why']) {
                    'profile' => 'the profile\'s own pair',
                    'claimed' => "it holds the Arabic of «{$row['claimed_by']}»",
                    'not_printed' => 'no form prints it',
                    'beside' => "printed beside it in {$row['beside']} " . ($row['beside'] === 1 ? 'form' : 'forms'),
                    'not_beside' => 'never printed beside it',
                    default => max($row['library']['apart'], $row['library']['alone']) === 0
                        ? 'no bilingual form prints either, so nothing tells'
                        : 'never printed beside it, in too few bilingual forms to tell',
                },
                $row['library']['together'],
                $row['library']['apart'],
                $row['library']['alone'],
            ));
        }

        return self::SUCCESS;
    }
}
