<?php

use App\Console\Commands\Formy\ApplyTemplateContentCommand;
use App\Http\Resources\FormResource;
use App\Models\Forms\Form;
use App\Service\Templates\TemplateContentFiles;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\Support\RepoTemplates;

/**
 * Twenty-eight house templates' rows still held copy their pages no longer show,
 * or, where a page shows its row's words, copy its content file no longer has:
 * file uploads and photos offered without the Lite plan, Formy's Zapier app, a
 * petition's alerts to a team, a pest control log "sent automatically" to the
 * customer, a hedge on Free's field limit, a hedge on signing, which every plan
 * has, and the Ministry of Labor's pages relayed on the subcontractor
 * agreement. The 2026-11-15 refresh (2026_11_15_050000) writes them with what
 * the pages render. With it, five templates' forms turn "save and continue
 * later" off. These cases pin what it writes, what it may not bring back, what
 * a new form gets, and that the content files roll back in layers.
 *
 * Four of the 28 left the file on 2026-11-26 with their content files: the
 * petition and three alumni templates were retired
 * (docs/seo/decision-log/2026-11-26-us-only-templates-retired.md), and
 * 2026_11_26_100000_unlist_us_only_templates unlists their rows. These cases
 * pin the 24 that stay.
 */
const B82_FILE = 'data/forms/templates/content-refresh-2026-11-15.json';

const B82_MIGRATION = 'migrations/2026_11_15_050000_apply_template_content_refresh_b82.php';

/** The files that wrote eleven of these rows before this one, newest first, and the migrations that apply them. */
const B82_EARLIER = [
    'data/forms/templates/content-refresh-2026-11-12.json' => 'migrations/2026_11_12_200000_apply_template_content_refresh_official_forms.php',
    'data/forms/templates/content-refresh-2026-10-16.json' => 'migrations/2026_10_16_120000_apply_template_content_refresh.php',
    'data/forms/templates/content-hotfix-2026-10-14.json' => 'migrations/2026_10_14_180100_apply_template_content_hotfix.php',
];

/**
 * The refresh the 2026_11_16_050000 migration applies (D6). It writes one of
 * these rows again, work-log's, with the copy its page took since, and
 * TemplateContentRefreshD6Test holds that row to it.
 */
const B82_LATER_FILE = 'data/forms/templates/content-refresh-2026-11-16.json';

const B82_LATER_MIGRATION = 'migrations/2026_11_16_050000_apply_template_content_refresh_d6.php';

/**
 * The rows-vs-files refresh the 2026_12_01_050000 migration applies. In
 * production it writes three of these rows' descriptions again, and
 * TemplateContentRefreshRowsVsFilesTest holds them to it: form-1345's, with the
 * encryption line its page took since (FORMY-TLS-CLAIM-SCOPE), and
 * game-merchandise-purchase's and photo-video-publication-consent's, with the
 * copy their pages show. Its entries are bound to production's ids, which a
 * fresh database gives other rows, so there they skip: the rows keep this
 * file's copy, and these cases see it. The content files' fallbacks carry the
 * rows-vs-files copy, so a fresh database seeds the two rows no earlier file
 * wrote with it, and this file writes them over it.
 */
const B82_ROWS_VS_FILES_FILE = 'data/forms/templates/content-refresh-2026-12-01.json';

const B82_ROWS_VS_FILES_MIGRATION = 'migrations/2026_12_01_050000_apply_template_rows_vs_files_refresh.php';

/**
 * The 21 rows with a claim (B8.1's pest control log first,
 * subcontractor-agreement last), then the three synced rows: health-declaration and B8.1's two sync templates
 * that have a row.
 */
const B82_SLUGS = [
    'pest-control-log-form-template',
    'contract-proposal-submission-form-template',
    'customer-onboarding-form-template',
    'cybersecurity-incident-report-form-template',
    'form-116',
    'form-119',
    'form-1345',
    'form-1346',
    'form-250',
    'form-5329',
    'hardware-or-software-purchase-request-form-template',
    'job-application-form-template',
    'maintenance-agreement-form-template',
    'photo-video-publication-consent-form-template',
    'trade-in-valuation-request-form-template',
    'transaction-dispute-resolution-form-template',
    'vehicle-damage-report-form-template',
    'vehicle-handover-form-template',
    'vehicle-inspection-checklist-form-template',
    'work-log-form-template',
    'subcontractor-agreement-form-template',
    'health-declaration-form-template',
    'game-merchandise-purchase-form-template',
    'work-completion-confirmation-form-template',
];

/**
 * Production's rows as the public API served them on 2026-11-15 between 04:45
 * and 04:48 (form-1346 at 10:56), as
 * docs/deployment/template-content-refresh-2026-11-15/d5-check.py digests each
 * column, and the columns the refresh rewrites in them.
 */
const B82_PRODUCTION_DIGESTS = [
    'pest-control-log-form-template' => ['name' => '5972034ee85f9261', 'short_description' => '2be0d7859d086775', 'description' => '239bcaf4645c2879', 'questions' => '433fd2995b0ae841', 'structure' => 'fed94bc5b9ea422b'],
    'contract-proposal-submission-form-template' => ['name' => 'ede9d03a6db18957', 'short_description' => '952ecc31bce756e5', 'description' => 'ee3b8b9995bc2fef', 'questions' => '4f53cda18c2baa0c', 'structure' => '303e3a1d2feda7f0'],
    'customer-onboarding-form-template' => ['name' => 'f6cd7d57250fb73c', 'short_description' => 'a12c7183905577bc', 'description' => 'a7abbde88ec3dc5e', 'questions' => '18c7e5a26131187c', 'structure' => 'ee1483eb8c2bb6ba'],
    'cybersecurity-incident-report-form-template' => ['name' => '890ee7058bea6795', 'short_description' => '026d011f61388c0d', 'description' => 'ab3a5fe697e87c8c', 'questions' => '7bfd94e931559cd8', 'structure' => 'b316a1d10833025b'],
    'form-116' => ['name' => 'bf0e2d765962c716', 'short_description' => '056bce9ce8a18c7d', 'description' => 'ee79031ee528bc3a', 'questions' => '105cba0958792fbe', 'structure' => 'b78723a28ad81913'],
    'form-119' => ['name' => '9ae31b22d51882bd', 'short_description' => '9b98635f350f557d', 'description' => 'e377def0c4637ed7', 'questions' => '94f84cc208d8f7e3', 'structure' => '64014d723c3bd237'],
    'form-1345' => ['name' => '75057f5718671112', 'short_description' => '821697de20b62d7d', 'description' => '57e40f7d9014795b', 'questions' => '56f2778a6844646c', 'structure' => 'f89eb56460367348'],
    'form-1346' => ['name' => '6c136fad4ffe7a8f', 'short_description' => '4c46b5a0848972ac', 'description' => 'ca6e463ad7de769a', 'questions' => 'd123db57fed52912', 'structure' => 'ac4be7ca11486c20'],
    'form-250' => ['name' => '187a783caf5abc71', 'short_description' => '05000a183e99b043', 'description' => '4a7bf265647092dc', 'questions' => '6e8fe6faeab377ee', 'structure' => 'cb66d1103d9c89b2'],
    'form-5329' => ['name' => 'bb0e1e9b0585f611', 'short_description' => '3f399602ffde3608', 'description' => 'cce91c8ff345517e', 'questions' => '93604ec4d0feb1dd', 'structure' => '6ef4d6a221acbdb5'],
    'hardware-or-software-purchase-request-form-template' => ['name' => 'ecf5d3f65891bb9b', 'short_description' => 'bdfef8b4565a10d4', 'description' => 'c0ee0be3b047be09', 'questions' => '146561d174f89afb', 'structure' => 'c7d7c20220fa700e'],
    'job-application-form-template' => ['name' => '7af0a5e79cd0fb7e', 'short_description' => '33a4c96728609310', 'description' => 'd3dfa999e3da3c6e', 'questions' => '4f53cda18c2baa0c', 'structure' => '3cd5c9e0549c41ba'],
    'maintenance-agreement-form-template' => ['name' => '762e57855b6171f1', 'short_description' => '68b9dbab29a74aa3', 'description' => 'cf13cf24018cb1ab', 'questions' => '90e9d3c04fa13c77', 'structure' => '4e17f6aae3f13278'],
    'photo-video-publication-consent-form-template' => ['name' => '04a4d78a451e27b5', 'short_description' => 'dcaa3ce03f4f06c7', 'description' => 'efc066ffb888310f', 'questions' => '9a78ec4076177ae5', 'structure' => '7e118d34dcd02d60'],
    'trade-in-valuation-request-form-template' => ['name' => 'd4a21593db6b7c42', 'short_description' => '34ab2b49713c61c3', 'description' => 'e895caecf62c595d', 'questions' => 'cb128d77c445b01a', 'structure' => '78dcf895a8bae12d'],
    'transaction-dispute-resolution-form-template' => ['name' => 'd9ec0db0612d99e3', 'short_description' => '26939d57657892ef', 'description' => '686af5eb8244296c', 'questions' => '104863b2e6717f4f', 'structure' => '59839d2c7b960e40'],
    'vehicle-damage-report-form-template' => ['name' => 'b2c0919acd347f28', 'short_description' => 'd47028a67976bb67', 'description' => '5be4ba418b7de84f', 'questions' => '40dabb3fdaeef52b', 'structure' => '91045ac916f0b48a'],
    'vehicle-handover-form-template' => ['name' => 'a3845575948c62a9', 'short_description' => '54b793568d1d652b', 'description' => 'f4cab8fcaa0c1702', 'questions' => '96aacf5e281183ad', 'structure' => '2f9e55b6fe1eff3f'],
    'vehicle-inspection-checklist-form-template' => ['name' => 'fdad67378557f7d6', 'short_description' => 'f37a1717a9ee5058', 'description' => '6e7ae7ad391cf00b', 'questions' => '86bed17f90622fd4', 'structure' => 'a9e6fcc0b0f9a6f5'],
    'work-log-form-template' => ['name' => '1b717040bcd59790', 'short_description' => '6394919a6248ccbf', 'description' => 'ad795e09bfb1598d', 'questions' => '0e5562bb7717fd6d', 'structure' => '74f9930a4575a6fb'],
    'subcontractor-agreement-form-template' => ['name' => '20ee8ad03e8c5a15', 'short_description' => 'cd4cc36ea99698e4', 'description' => '8f45d236cc957658', 'questions' => '53476d95b789d82c', 'structure' => '0e8c85b760f342e1'],
    'health-declaration-form-template' => ['name' => '990d6558b1771527', 'short_description' => '590ec3a4c00145d2', 'description' => '110af803750622a8', 'questions' => 'a5732f4cbc5ed0fa', 'structure' => '4e6c16288c037bbf'],
    'game-merchandise-purchase-form-template' => ['name' => '6156b26af45a4136', 'short_description' => '12376d48f1af9f52', 'description' => '12ae32cb1ec02d01', 'questions' => 'acda9e85f14bd55d', 'structure' => 'c88a74533c72f346'],
    'work-completion-confirmation-form-template' => ['name' => '9d94f2bdcc816e39', 'short_description' => '5d50b84eb08a4d69', 'description' => '54a78e310ab11357', 'questions' => '4f53cda18c2baa0c', 'structure' => '8d536011eb3f8d83'],
];

const B82_PRODUCTION_CHANGES = [
    'pest-control-log-form-template' => ['name', 'short_description', 'description', 'questions', 'structure'],
    'contract-proposal-submission-form-template' => ['name', 'short_description', 'description', 'questions', 'structure'],
    'customer-onboarding-form-template' => ['name', 'short_description', 'description', 'questions', 'structure'],
    'cybersecurity-incident-report-form-template' => ['name', 'short_description', 'description', 'questions', 'structure'],
    'form-116' => ['description'],
    'form-119' => ['description'],
    'form-1345' => ['description'],
    'form-1346' => ['description'],
    'form-250' => ['description'],
    'form-5329' => ['description'],
    'hardware-or-software-purchase-request-form-template' => ['name', 'short_description', 'description', 'questions', 'structure'],
    'job-application-form-template' => ['name', 'short_description', 'description', 'questions', 'structure'],
    'maintenance-agreement-form-template' => ['description'],
    'photo-video-publication-consent-form-template' => ['description'],
    'trade-in-valuation-request-form-template' => ['short_description', 'description', 'questions'],
    'transaction-dispute-resolution-form-template' => ['name', 'short_description', 'description', 'questions', 'structure'],
    'vehicle-damage-report-form-template' => ['short_description', 'description', 'questions', 'structure'],
    'vehicle-handover-form-template' => ['description', 'questions'],
    'vehicle-inspection-checklist-form-template' => ['short_description', 'description', 'questions'],
    'work-log-form-template' => ['short_description', 'description', 'questions', 'structure'],
    'subcontractor-agreement-form-template' => ['short_description', 'description', 'questions'],
    'health-declaration-form-template' => ['description', 'questions', 'structure'],
    'game-merchandise-purchase-form-template' => ['name', 'short_description', 'description', 'questions', 'structure'],
    'work-completion-confirmation-form-template' => ['short_description', 'description', 'questions', 'structure'],
];

/**
 * A line of each claim row as production serves it (the runbook's table gives
 * each claim's column): none may come back. The first is the line B8.1
 * named. subcontractor-agreement's row also relays the Ministry of Labor's
 * pages, which its page no longer cites. maintenance-agreement's line is the
 * start of its hedge on signing, "ובהתאם למסלול הנוכחי", which the row stores
 * with a link inside it.
 */
const B82_ROW_CLAIMS = [
    'pest-control-log-form-template' => ['נשלח אוטומטית למייל הלקוח', 'לצרף תמונות מהשטח, לקבל חתימת לקוח'],
    'contract-proposal-submission-form-template' => ['and supporting files in one contract proposal intake form'],
    'customer-onboarding-form-template' => ['business needs and documents', 'any documents you need'],
    'cybersecurity-incident-report-form-template' => ['any screenshots, files, or logs', 'לקבל קבצים תומכים ולחבר'],
    'form-116' => ['ומצרפים תלושים ומסמכים.', 'התלוש האחרון מכל מעסיק, האישור'],
    'form-119' => ['צירוף אישור הזכאות והערות', 'צירוף אישור הזכאות ואת ההורדה'],
    'form-1345' => ['וצירוף מסמכים, למשל'],
    'form-1346' => ['מצרף מסמכים ומאשר'],
    'form-250' => ['ומסמכים ותמונות. חלק 4'],
    'form-5329' => ['המסמכים שנוגעים לו, ומאשר'],
    'hardware-or-software-purchase-request-form-template' => ['webhook or Zapier integration'],
    'job-application-form-template' => ['webhook or Zapier integration'],
    'maintenance-agreement-form-template' => ['הנוסח המקצועי שלכם ובהתאם ל'],
    'photo-video-publication-consent-form-template' => ['העתקה של התבנית במלואה עשויה לדרוש מסלול גבוה יותר'],
    'trade-in-valuation-request-form-template' => ['ומצרף תמונות, כדי לקבל', 'מהנייד עם תמונות. כל בקשה'],
    'transaction-dispute-resolution-form-template' => ['webhook or Zapier integration', 'לקבל קבצים תומכים ולרכז'],
    'vehicle-damage-report-form-template' => ['ומצרף תמונות. הארגון מקבל', 'וצירוף תמונות מזירת האירוע ומהנזק.'],
    'vehicle-handover-form-template' => ['דיגיטלי עם תמונות וחתימה', 'נשמרת עם תמונות וחתימה, אפשר להפיק PDF ולחבר'],
    'vehicle-inspection-checklist-form-template' => ['לכל פריט, צירוף תמונות וחתימה', 'אפשר לצרף תמונות, להוסיף הערות'],
    'work-log-form-template' => ['חתימה וצירוף תמונות מהשטח', 'לצרף תמונות ולחתום'],
    'subcontractor-agreement-form-template' => ['www.gov.il', 'משרד העבודה', 'מצרף מסמכים וחותם'],
];

/** Copy no entry may carry: the earlier files' retired phrases. */
const B82_RETIRED_COPY = [
    'מחייב משפטית',
    'מד אוץ',
    'טופס 101 מקוון',
    'המוסד לביטוח לאומי',
    'מעודכנת ל-2026',
    'מעודכן ל-2026',
    'גם כשאין חובה פורמלית',
    'בתבנית אפשר ליצור הסכם הארכה',
    'על חשבון הביטוח הלאומי',
];

/**
 * The five templates whose forms no longer offer "save and continue later",
 * and where a new form's structure comes from: the API serves the three owned
 * templates from their files and health-declaration from its row; purchase-order
 * is an upstream template, whose Hebrew layer's structure the page and "use
 * this template" put over the upstream one (template-localization.js).
 */
const B82_SAVE_FOR_LATER = [
    'employee-onboarding-form-template' => 'api',
    'performance-evaluation-form-template' => 'api',
    'employee-performance-appraisal-form-template' => 'api',
    'health-declaration-form-template' => 'api',
    'purchase-order-form-template' => 'he',
];

/**
 * The rows a fresh database seeds: owned templates (P08's pest control log
 * among them) have no row there, and their files no longer carry this copy.
 */
function b82LegacySlugs(): array
{
    return RepoTemplates::legacySlugs(B82_SLUGS);
}

function b82Entries(): array
{
    return json_decode(file_get_contents(resource_path(B82_FILE)), true, flags: JSON_THROW_ON_ERROR)['templates'];
}

/** The entries as the command reads them: `{}` stays an object. */
function b82Columns(string $path = B82_FILE): array
{
    $file = json_decode(file_get_contents(resource_path($path)), false, flags: JSON_THROW_ON_ERROR);

    return collect($file->templates)->mapWithKeys(fn (object $entry) => [$entry->slug => $entry->columns])->all();
}

/** The slugs a content file writes. */
function b82SlugsIn(string $file): array
{
    return array_column(json_decode(file_get_contents(resource_path($file)), true, flags: JSON_THROW_ON_ERROR)['templates'], 'slug');
}

/**
 * The rows each earlier file wrote last before this one, by file, newest
 * first: a row two files wrote is the newer one's.
 *
 * @return array<string, list<string>>
 */
function b82SlugsHeldByEarlierFiles(): array
{
    $held = [];
    $taken = [];
    foreach (array_keys(B82_EARLIER) as $file) {
        $held[$file] = array_values(array_diff(array_intersect(b82LegacySlugs(), b82SlugsIn($file)), $taken));
        $taken = [...$taken, ...$held[$file]];
    }

    return $held;
}

/** The slugs whose rows the later refresh writes again. */
function b82SlugsRewrittenLater(): array
{
    return array_values(array_intersect(b82LegacySlugs(), b82SlugsIn(B82_LATER_FILE)));
}

/** The slugs whose rows still hold this file's copy. */
function b82HeldSlugs(): array
{
    return array_values(array_diff(b82LegacySlugs(), b82SlugsRewrittenLater()));
}

/** The slugs whose rows the rows-vs-files refresh writes again in production. */
function b82SlugsRefreshedLater(): array
{
    return array_values(array_intersect(b82LegacySlugs(), b82SlugsIn(B82_ROWS_VS_FILES_FILE)));
}

/**
 * Of those, the rows no earlier file wrote: a fresh database seeds them from
 * the content files, which carry the rows-vs-files copy, and this file writes
 * them over it.
 */
function b82SlugsSeededFromRowsVsFiles(): array
{
    return array_values(array_diff(b82SlugsRefreshedLater(), array_merge(...array_values(b82SlugsHeldByEarlierFiles())), b82SlugsRewrittenLater()));
}

/**
 * The rows no other file writes: a fresh database seeds them from the content
 * files, which carry this file's entries.
 */
function b82SlugsSeededOnly(): array
{
    return array_values(array_diff(b82LegacySlugs(), array_merge(...array_values(b82SlugsHeldByEarlierFiles())), b82SlugsRewrittenLater(), b82SlugsRefreshedLater()));
}

function applyB82File(string $file, array $options = []): array
{
    $status = Artisan::call('formy:apply-template-content', ['file' => resource_path($file)] + $options);

    return [$status, Artisan::output()];
}

function b82UnchangedSummary(int $count): string
{
    return "Would update 0 template(s), unchanged {$count}, skipped 0.";
}

/** This file's dry run over the rows that still hold its copy. */
function b82DryRunOfHeldRows(): array
{
    return applyB82File(B82_FILE, ['--dry-run' => true, '--only' => implode(',', b82HeldSlugs())]);
}

/**
 * The text and its prose, as d5-check.py's searchable() reads a row: tags out
 * (the end of a block as a line break), entities decoded, runs of spaces
 * collapsed. A line that spans a tag, as form-250's spans two table cells, is
 * found only in the prose.
 */
function b82Searchable(string $raw): string
{
    $prose = preg_replace('/<(?:br|\/p|\/li|\/h\d)[^>]*>/u', "\n", $raw);
    $prose = preg_replace('/<[^>]+>/u', ' ', $prose);

    return $raw . "\n" . html_entity_decode(preg_replace('/[ \t]+/u', ' ', $prose), ENT_QUOTES | ENT_HTML5, 'UTF-8');
}

/** d5-check.py's digest(): sha256 of the JSON with sorted keys and no spaces, its first 16 hex digits. */
function b82Digest(mixed $value): string
{
    $sort = function (mixed $value) use (&$sort): mixed {
        if ($value instanceof stdClass) {
            $properties = get_object_vars($value);
            ksort($properties, SORT_STRING);

            return (object) array_map($sort, $properties);
        }

        return is_array($value) ? array_map($sort, $value) : $value;
    };

    return substr(hash('sha256', json_encode($sort($value), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_LINE_TERMINATORS | JSON_THROW_ON_ERROR)), 0, 16);
}

/** The ids of the anchors (`id="…"`) in a page's HTML. */
function b82AnchorIds(?string $html): array
{
    preg_match_all('/\bid="([^"]+)"/', (string) $html, $matches);

    return $matches[1];
}

/** The structure a new form from the template starts from (see B82_SAVE_FOR_LATER). */
function b82TemplateStructure($test, string $slug): array
{
    if (B82_SAVE_FOR_LATER[$slug] === 'he') {
        return app(TemplateContentFiles::class)->content($slug)['he']['structure'];
    }

    return $test->getJson(route('templates.show', $slug))->assertSuccessful()->json('structure');
}

/**
 * Saves the form a "use this template" start sends: Formy's defaults, with
 * "save and continue later" on as initForm.js sets it, and the template's
 * structure over them (createFlow.js buildCreateFormData).
 */
function b82FormFromTemplate($test, $user, $workspace, array $structure): Form
{
    $data = (new FormResource($test->makeForm($user, $workspace, ['visibility' => 'draft'])))->toArray(request());
    $data = array_merge($data, ['save_for_later' => true], $structure);
    $response = $test->postJson(route('open.forms.store'), $data)->assertSuccessful();

    return Form::findOrFail($response->json('form.id'));
}

it('has written the pages\' copy into the 24 rows through the deploy migration', function () {
    [$status, $output] = b82DryRunOfHeldRows();

    expect(b82SlugsRewrittenLater())->toBe(['work-log-form-template'])
        ->and($status)->toBe(0)
        ->and($output)->toContain(b82UnchangedSummary(count(b82HeldSlugs())));

    $rows = DB::table('templates')->whereIn('slug', b82LegacySlugs())->get()->keyBy('slug');
    expect($rows->keys()->sort()->values()->all())->toBe(collect(b82LegacySlugs())->sort()->values()->all());
    foreach ($rows as $row) {
        expect($row->updated_at)->toBe($row->created_at, $row->slug)
            ->and($row->creator_id)->toBeNull();
    }

    // A fresh database seeds the rows from the content files, which carry these entries, the later
    // file's for the row it writes again, and the rows-vs-files refresh's for the rows it writes again.
    // So it wrote the ten rows an earlier file had written, that one and those two, and kept what it
    // replaced: the earlier file's copy, the later file's, or the rows-vs-files refresh's.
    expect(b82SlugsSeededFromRowsVsFiles())->toBe(['photo-video-publication-consent-form-template', 'game-merchandise-purchase-form-template']);
    $held = b82SlugsHeldByEarlierFiles();
    expect($held)->toBe([
        'data/forms/templates/content-refresh-2026-11-12.json' => ['form-116', 'form-119', 'form-1345', 'form-1346', 'form-250', 'form-5329'],
        // P11 owned the vehicle handover, so a fresh database has no row for it.
        'data/forms/templates/content-refresh-2026-10-16.json' => [
            'trade-in-valuation-request-form-template',
            'vehicle-damage-report-form-template',
            'vehicle-inspection-checklist-form-template',
        ],
        'data/forms/templates/content-hotfix-2026-10-14.json' => ['health-declaration-form-template'],
    ]);

    $snapshots = DB::table('template_content_snapshots')->where('source', 'content-refresh-2026-11-15')->get()->keyBy('template_id');
    $slugsById = $rows->pluck('slug', 'id');
    expect($snapshots->keys()->map(fn ($id) => $slugsById[$id])->sort()->values()->all())
        ->toBe(collect(array_merge(b82SlugsRewrittenLater(), b82SlugsSeededFromRowsVsFiles(), ...array_values($held)))->sort()->values()->all());

    foreach ($held as $file => $slugs) {
        $earlier = collect(json_decode(file_get_contents(resource_path($file)), true, flags: JSON_THROW_ON_ERROR)['templates'])->keyBy('slug');
        foreach ($slugs as $slug) {
            $replaced = json_decode($snapshots[$rows[$slug]->id]->columns, true);
            expect($replaced)->not->toBeEmpty();
            foreach ($replaced as $column => $value) {
                $earlierValue = $earlier[$slug]['columns'][$column];
                expect(is_string($earlierValue) ? $value : json_decode($value, true))->toEqual($earlierValue, "{$slug}.{$column}");
            }
        }
    }

    $later = collect(json_decode(file_get_contents(resource_path(B82_LATER_FILE)), true, flags: JSON_THROW_ON_ERROR)['templates'])->keyBy('slug');
    foreach (b82SlugsRewrittenLater() as $slug) {
        $replaced = json_decode($snapshots[$rows[$slug]->id]->columns, true);
        expect($replaced)->not->toBeEmpty();
        foreach ($replaced as $column => $value) {
            $laterValue = $later[$slug]['columns'][$column];
            expect(is_string($laterValue) ? $value : json_decode($value, true))->toEqual($laterValue, "{$slug}.{$column}");
        }
    }

    $rowsVsFiles = collect(json_decode(file_get_contents(resource_path(B82_ROWS_VS_FILES_FILE)), true, flags: JSON_THROW_ON_ERROR)['templates'])->keyBy('slug');
    foreach (b82SlugsSeededFromRowsVsFiles() as $slug) {
        $replaced = json_decode($snapshots[$rows[$slug]->id]->columns, true);
        expect(array_keys($replaced))->toBe(['description'], $slug)
            ->and($replaced['description'])->toBe($rowsVsFiles[$slug]['columns']['description'], $slug);
    }
});

it('changes nothing on a second run', function () {
    $before = DB::table('templates')->whereIn('slug', b82LegacySlugs())->get(['slug', 'updated_at', ...ApplyTemplateContentCommand::COLUMNS])->keyBy('slug')->all();
    $snapshots = DB::table('template_content_snapshots')->count();

    [$status, $output] = applyB82File(B82_FILE, ['--only' => implode(',', b82HeldSlugs())]);

    expect($status)->toBe(0)
        ->and($output)->toContain('Updated 0 template(s), unchanged ' . count(b82HeldSlugs()) . ', skipped 0.')
        ->and(DB::table('template_content_snapshots')->count())->toBe($snapshots)
        ->and(DB::table('templates')->whereIn('slug', b82LegacySlugs())->get(['slug', 'updated_at', ...ApplyTemplateContentCommand::COLUMNS])->keyBy('slug')->all())->toEqual($before);
});

it('ships a refresh file that the form builder can load', function () {
    $entries = b82Entries();

    expect(array_column($entries, 'slug'))->toBe(B82_SLUGS);

    foreach ($entries as $entry) {
        $columns = $entry['columns'];
        $json = json_encode($columns, JSON_UNESCAPED_UNICODE);
        expect(array_keys($columns))->toBe(ApplyTemplateContentCommand::COLUMNS)
            ->and(mb_strlen($columns['name']))->toBeLessThanOrEqual(255);
        foreach (B82_RETIRED_COPY as $phrase) {
            expect($json)->not->toContain($phrase);
        }

        $ids = array_column($columns['structure']['properties'], 'id');
        expect($ids)->toHaveCount(count($columns['structure']['properties']))
            ->and(array_unique($ids))->toBe($ids)
            ->and($ids)->not->toContain('-');

        foreach ($columns['structure']['properties'] as $property) {
            $optionIds = array_column($property[$property['type']]['options'] ?? [], 'id');
            expect(array_unique($optionIds))->toBe($optionIds)
                ->and($optionIds)->not->toContain('-');
        }
    }
});

it('rewrites in production\'s rows only the columns their pages changed', function () {
    foreach (b82Columns() as $slug => $columns) {
        $changed = array_values(array_filter(
            ApplyTemplateContentCommand::COLUMNS,
            fn (string $column) => b82Digest($columns->{$column}) !== B82_PRODUCTION_DIGESTS[$slug][$column],
        ));

        expect($changed)->toBe(B82_PRODUCTION_CHANGES[$slug], $slug);
    }
});

it('takes the claims out of the rows', function () {
    $entries = collect(b82Entries())->keyBy('slug')->map(fn (array $entry) => b82Searchable(json_encode($entry['columns'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)));

    // form-250's line spans two table cells, so only the prose holds it. Production's row before this file,
    // the 2026-11-12 refresh's entry, did.
    $before = collect(json_decode(file_get_contents(resource_path(array_key_first(B82_EARLIER))), true, flags: JSON_THROW_ON_ERROR)['templates'])->firstWhere('slug', 'form-250')['columns'];
    $raw = json_encode($before, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    expect(b82Digest($before['description']))->toBe(B82_PRODUCTION_DIGESTS['form-250']['description'])
        ->and($raw)->not->toContain('ומסמכים ותמונות. חלק 4')
        ->and(b82Searchable($raw))->toContain('ומסמכים ותמונות. חלק 4');

    expect(array_keys(B82_ROW_CLAIMS))->toBe(array_slice(B82_SLUGS, 0, 21));
    foreach (B82_ROW_CLAIMS as $slug => $claims) {
        foreach ($claims as $claim) {
            expect($entries[$slug])->not->toContain($claim);
        }
    }

    // Where a page keeps an upload, it names the plan.
    foreach (['form-116', 'form-119', 'form-1345', 'form-1346', 'form-250', 'form-5329'] as $slug) {
        expect($entries[$slug])->toMatch('/(?:לייט|Lite) ומעלה/u');
    }

    // The subcontractor agreement rests on the law alone: the Knesset's three amendments, and no ministry page
    // (B82_ROW_CLAIMS). Its uploads name the plan, in the page's lead too, which the page shows from the row.
    $subcontractor = $entries['subcontractor-agreement-form-template'];
    expect(substr_count($subcontractor, 'https://fs.knesset.gov.il/'))->toBe(3)
        ->and(b82Columns()['subcontractor-agreement-form-template']->short_description)->toContain('מצרף מסמכים (ממסלול לייט) וחותם');

    // The maintenance agreement's page shows its row's description: signing on every plan, with Free's limits.
    expect(b82Columns()['maintenance-agreement-form-template']->description)
        ->toContain('חתימה זמינה <a href="/pricing">בכל המסלולים</a>, ובמסלול Free עד 5 מסמכים חתומים בחודש קלנדרי ועד 3 שלבי חתימה בסבב.');
});

it('seeds a fresh database with the rows as the entries read', function () {
    $files = app(TemplateContentFiles::class);
    $columns = b82Columns();
    // The row the later refresh writes again seeds with its entry.
    $columns = array_merge($columns, array_intersect_key(b82Columns(B82_LATER_FILE), array_flip(b82SlugsRewrittenLater())));
    // The content files carry the columns the rows-vs-files refresh writes in production: three descriptions.
    $refreshed = array_intersect_key(b82Columns(B82_ROWS_VS_FILES_FILE), $columns);
    expect(array_map(fn (object $entry) => array_keys(get_object_vars($entry)), $refreshed))->toBe([
        'form-1345' => ['description'],
        'game-merchandise-purchase-form-template' => ['description'],
        'photo-video-publication-consent-form-template' => ['description'],
    ]);
    foreach ($refreshed as $slug => $entry) {
        $columns[$slug] = (object) array_merge(get_object_vars($columns[$slug]), get_object_vars($entry));
    }

    foreach (b82LegacySlugs() as $slug) {
        // Read as objects, as the entries are: `{}` and `[]` differ.
        $fallback = json_decode(file_get_contents($files->root() . "/content/{$slug}.json"), false, flags: JSON_THROW_ON_ERROR)->fallback;
        foreach (ApplyTemplateContentCommand::COLUMNS as $column) {
            expect(b82Digest($fallback->{$column}))->toBe(b82Digest($columns[$slug]->{$column}), "{$slug}.{$column}");
        }
    }

    // The rows no other file writes are the seed's, untouched by the migration.
    [, $output] = applyB82File(B82_FILE, ['--dry-run' => true, '--only' => implode(',', b82SlugsSeededOnly())]);
    // 15 before P08 owned the pest control log and the job application, 13 before P11's owned files,
    // 12 before the three alumni templates were retired on 2026-11-26, 9 before the rows-vs-files
    // refresh wrote game-merchandise-purchase and photo-video-publication-consent again.
    expect(b82SlugsSeededOnly())->toHaveCount(7)
        ->and($output)->toContain(b82UnchangedSummary(count(b82SlugsSeededOnly())));
});

it('gives no field the id of an anchor on its page', function () {
    $files = app(TemplateContentFiles::class);

    foreach (b82Entries() as $entry) {
        $slug = $entry['slug'];
        if ($files->isOwned($slug)) {
            continue;
        }
        $content = $files->content($slug) ?? [];
        $ids = array_column($entry['columns']['structure']['properties'], 'id');
        $anchors = array_merge(
            b82AnchorIds($entry['columns']['description']),
            b82AnchorIds($content['he']['description'] ?? null),
            b82AnchorIds($content['fallback']['description'] ?? null),
        );

        expect($files->isOwned($slug))->toBeFalse($slug)
            ->and(array_values(array_intersect($ids, $anchors)))->toBe([], $slug);
    }
});

it('starts a new form from the template with save and continue later off', function (string $slug) {
    Http::preventStrayRequests();
    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);

    $structure = b82TemplateStructure($this, $slug);
    expect($structure)->toMatchArray(['save_for_later' => false, 'auto_save' => false, 'enable_partial_submissions' => false])
        ->and($structure)->not->toHaveKey('privacy_preset');

    // Basic includes "save and continue later"; the new form keeps it off.
    $form = b82FormFromTemplate($this, $user, $workspace, $structure);
    expect($form->save_for_later)->toBeFalse()
        ->and($form->offersSaveForLater())->toBeFalse()
        ->and($form->collectsPartialResponses())->toBeFalse();
})->with(array_keys(B82_SAVE_FOR_LATER));

it('leaves the setting of a form made before the refresh as it was', function () {
    Http::preventStrayRequests();
    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);
    $migration = require database_path(B82_MIGRATION);

    // Before the refresh, health-declaration's row holds the hotfix's form, which left the setting to the default.
    $migration->down();
    $before = b82TemplateStructure($this, 'health-declaration-form-template');
    expect($before)->not->toHaveKey('save_for_later');
    $existing = b82FormFromTemplate($this, $user, $workspace, $before);
    // And a form from an owned template's file as it read before this change.
    $owned = b82TemplateStructure($this, 'employee-onboarding-form-template');
    unset($owned['save_for_later']);
    $existingOwned = b82FormFromTemplate($this, $user, $workspace, $owned);
    $forms = DB::table('forms')->orderBy('id')->get(['id', 'save_for_later', 'updated_at'])->all();
    expect($existing->save_for_later)->toBeTrue()
        ->and($existing->offersSaveForLater())->toBeTrue()
        ->and($existingOwned->save_for_later)->toBeTrue();

    $migration->up();

    // The forms keep their setting; only a form made from now on starts with it off.
    expect(DB::table('forms')->orderBy('id')->get(['id', 'save_for_later', 'updated_at'])->all())->toEqual($forms)
        ->and($existing->fresh()->offersSaveForLater())->toBeTrue()
        ->and(b82TemplateStructure($this, 'health-declaration-form-template')['save_for_later'])->toBeFalse();
    $new = b82FormFromTemplate($this, $user, $workspace, b82TemplateStructure($this, 'health-declaration-form-template'));
    expect($new->save_for_later)->toBeFalse()
        ->and($new->offersSaveForLater())->toBeFalse();
});

it('gives the rows the earlier files\' copy back when the migration is rolled back', function () {
    $migration = require database_path(B82_MIGRATION);
    // Rolled back first, newest first, the later refreshes give their rows this file's copy to restore.
    $later = require database_path(B82_LATER_MIGRATION);
    $rowsVsFiles = require database_path(B82_ROWS_VS_FILES_MIGRATION);
    $before = DB::table('templates')->whereIn('slug', b82LegacySlugs())->pluck('updated_at', 'slug')->all();

    $rowsVsFiles->down();
    $later->down();
    $migration->down();

    // Each row an earlier file wrote holds that file's copy again; the rest hold the seed's: this file's,
    // the later file's for the row it writes again, and the rows-vs-files refresh's for the two it seeds.
    foreach (b82SlugsHeldByEarlierFiles() as $file => $slugs) {
        [, $output] = applyB82File($file, ['--dry-run' => true, '--only' => implode(',', $slugs)]);
        expect($output)->toContain(b82UnchangedSummary(count($slugs)));
    }
    [, $output] = applyB82File(B82_FILE, ['--dry-run' => true, '--only' => implode(',', b82SlugsSeededOnly())]);
    expect($output)->toContain(b82UnchangedSummary(count(b82SlugsSeededOnly())));
    [, $output] = applyB82File(B82_LATER_FILE, ['--dry-run' => true, '--only' => implode(',', b82SlugsRewrittenLater())]);
    expect($output)->toContain(b82UnchangedSummary(count(b82SlugsRewrittenLater())))
        ->and(DB::table('template_content_snapshots')->where('source', 'content-refresh-2026-11-15')->exists())->toBeFalse();
    $refreshed = b82Columns(B82_ROWS_VS_FILES_FILE);
    foreach (b82SlugsSeededFromRowsVsFiles() as $slug) {
        expect(DB::table('templates')->where('slug', $slug)->value('description'))->toBe($refreshed[$slug]->description, $slug);
    }

    $migration->up();
    $later->up();
    $rowsVsFiles->up();

    [, $output] = b82DryRunOfHeldRows();
    expect($output)->toContain(b82UnchangedSummary(count(b82HeldSlugs())))
        ->and(DB::table('templates')->whereIn('slug', b82LegacySlugs())->pluck('updated_at', 'slug')->all())->toBe($before);
});

it('keeps the earlier files\' rollbacks off the rows it holds', function () {
    foreach (b82SlugsHeldByEarlierFiles() as $file => $slugs) {
        [$status, $output] = applyB82File($file, ['--rollback' => true, '--only' => implode(',', $slugs)]);

        expect($status)->toBe(0)
            ->and($output)->toContain('Restored 0 template(s), skipped ' . count($slugs) . '.');
        foreach ($slugs as $slug) {
            expect($output)->toContain("skip {$slug}: changed since this file was applied");
        }
    }

    [, $output] = b82DryRunOfHeldRows();
    expect($output)->toContain(b82UnchangedSummary(count(b82HeldSlugs())));
});

it('fails the migration when the command fails', function () {
    Artisan::shouldReceive('call')
        ->once()
        ->withArgs(fn (string $command, array $parameters) => $command === ApplyTemplateContentCommand::class
            && $parameters['file'] === resource_path(B82_FILE))
        ->andReturn(1);
    $migration = require database_path(B82_MIGRATION);

    expect(fn () => $migration->up())->toThrow(RuntimeException::class, 'formy:apply-template-content failed');
});
