<?php

namespace Tests\Feature\Employees;

use App\Models\Employees\EmployeeCase;
use App\Models\Employees\EmployeeCaseItem;
use App\Models\Employees\EmployeeContractType;
use App\Models\Employees\EmployeeDocumentType;
use App\Models\Employees\EmployeeFile;
use App\Models\Employees\EmployeeFilePage;
use App\Models\Employees\EmployeeMemberRole;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Employees\CaseStatus;
use App\Service\Employees\CatalogSeeder;
use App\Service\Employees\EmployeeCases;
use App\Service\Employees\EmployeesAccess;
use App\Service\Employees\PortalLinks;
use App\Service\FeatureFlags\FeatureFlags;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Shared set-up for the employee-onboarding feature tests: a workspace with
 * the product on, members in each role, the seeded catalog, contract types,
 * hires' files with their items, and portal links.
 */
final class EmployeesFixtures
{
    /** A workspace whose admin holds the flag; the admin is signed in unless told otherwise. */
    public static function workspace(TestCase $test, bool $login = true, ?string $tier = null): array
    {
        $owner = $tier !== null ? $test->createUserOnTier($tier) : $test->createUser();
        $workspace = $test->createUserWorkspace($owner);
        FeatureFlags::set($owner, EmployeesAccess::FEATURE, true);
        if ($login) {
            $test->actingAsUser($owner);
        }

        return [$owner, $workspace];
    }

    /** Signs this user in, replacing whoever was. */
    public static function login(TestCase $test, User $user): User
    {
        $test->actingAsGuest()->actingAsUser($user);

        return $user;
    }

    /** Another member of the workspace, with an explicit product role if given. */
    public static function member(TestCase $test, Workspace $workspace, string $workspaceRole = User::ROLE_USER, ?string $role = null): User
    {
        $user = $test->createUser();
        $user->workspaces()->attach($workspace->id, ['role' => $workspaceRole]);
        if ($role !== null) {
            EmployeeMemberRole::query()->create(['workspace_id' => $workspace->id, 'user_id' => $user->id, 'role' => $role]);
        }

        return $user;
    }

    public static function catalog(Workspace $workspace): void
    {
        app(CatalogSeeder::class)->ensure($workspace);
    }

    public static function contractType(Workspace $workspace, array $attributes = []): EmployeeContractType
    {
        return EmployeeContractType::query()->create($attributes + [
            'workspace_id' => $workspace->id,
            'name' => 'גננת',
            'role' => 'גננת',
            'hourly_rate' => 40,
            'status' => EmployeeContractType::STATUS_READY,
            'position' => 10,
        ]);
    }

    public static function documentType(Workspace $workspace, string $key): EmployeeDocumentType
    {
        return EmployeeDocumentType::query()->where('workspace_id', $workspace->id)->where('key', $key)->firstOrFail();
    }

    /** A hire's file with its items, created the way the API creates one. */
    public static function case(Workspace $workspace, User $by, array $attributes = [], ?EmployeeContractType $type = null): EmployeeCase
    {
        self::catalog($workspace);
        $type ??= EmployeeContractType::query()->where('workspace_id', $workspace->id)->whereNull('archived_at')->first() ?? self::contractType($workspace);

        return app(EmployeeCases::class)->create($workspace, $by, $attributes + [
            'full_name' => 'דנה כהן',
            'id_number' => self::validId(random_int(1000000, 9999999)),
            'phone' => '+972525551234',
            'email' => 'dana@example.test',
            'contract_type_id' => $type->id,
            'start_date' => now()->addDays(10)->toDateString(),
            'site' => 'גן חבצלת',
        ]);
    }

    /** Marks the file sent, as the first send would. */
    public static function sent(EmployeeCase $case): EmployeeCase
    {
        $case->forceFill(['sent_at' => now()])->save();
        CaseStatus::refresh($case);

        return $case->refresh();
    }

    public static function item(EmployeeCase $case, string $key): EmployeeCaseItem
    {
        return EmployeeCaseItem::query()
            ->where('case_id', $case->id)
            ->whereHas('documentType', fn ($q) => $q->where('key', $key))
            ->with('documentType')
            ->firstOrFail();
    }

    /** A portal link for the file (or for one item of it); returns the raw token. */
    public static function token(EmployeeCase $case, ?EmployeeCaseItem $item = null): string
    {
        return app(PortalLinks::class)->issue($case, null, 'copy', $item)['token'];
    }

    /** A filed page in the item, as the file ingest leaves a direct upload. */
    public static function filedPage(EmployeeCaseItem $item, ?string $part = null, array $pageAttributes = []): EmployeeFilePage
    {
        $case = $item->case ?? EmployeeCase::query()->findOrFail($item->case_id);
        $file = EmployeeFile::query()->create([
            'id' => (string) Str::uuid(),
            'workspace_id' => $case->workspace_id,
            'case_id' => $case->id,
            'item_id' => $item->id,
            'part_key' => $part,
            'source' => EmployeeFile::SOURCE_HIRE,
            'status' => EmployeeFile::STATUS_FILED,
            'original_name' => 'scan.jpg',
            'mime' => 'image/jpeg',
            'size' => 1000,
            'page_count' => 1,
            'path' => 'employees/test/' . Str::random(8) . '.jpg',
            'sha256' => hash('sha256', Str::random(16)),
        ]);

        return EmployeeFilePage::query()->create($pageAttributes + [
            'file_id' => $file->id,
            'case_id' => $case->id,
            'item_id' => $item->id,
            'page_number' => 1,
            'part_key' => $part,
            'ignored' => false,
        ]);
    }

    /** A valid nine-digit Israeli ID number built on these eight digits. */
    public static function validId(int $base): string
    {
        $digits = str_pad((string) $base, 8, '0', STR_PAD_LEFT);
        $sum = 0;
        foreach (str_split($digits) as $i => $digit) {
            $value = (int) $digit * ($i % 2 === 0 ? 1 : 2);
            $sum += $value > 9 ? $value - 9 : $value;
        }

        return $digits . (string) ((10 - $sum % 10) % 10);
    }

    /** A small real PNG as the signature pad sends it. */
    public static function signature(int $width = 120, int $height = 40): string
    {
        $image = imagecreatetruecolor($width, $height);
        imagefill($image, 0, 0, imagecolorallocate($image, 255, 255, 255));
        imageline($image, 5, 30, $width - 5, 8, imagecolorallocate($image, 0, 0, 0));
        ob_start();
        imagepng($image);
        $png = (string) ob_get_clean();
        imagedestroy($image);

        return 'data:image/png;base64,' . base64_encode($png);
    }
}
