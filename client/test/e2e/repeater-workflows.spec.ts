import {
    errors,
    expect,
    test as base,
    type Frame,
    type Locator,
    type Page,
} from "@playwright/test";
import he from "../../i18n/lang/he.json" with { type: "json" };
import { measureRenderedTextContrast, settleColors } from "./helpers/text-contrast";

const API_BASE_URL =
    process.env.PLAYWRIGHT_API_BASE_URL || "http://127.0.0.1:8089";

type Field = Record<string, unknown>;
type OwnedForm = {
    id: number;
    slug: string;
    title: string;
    workspace_id: number;
};
type CreateForm = (
    properties: Field[],
    overrides?: Record<string, unknown>,
) => Promise<OwnedForm>;
type EditorSaveMatch = string | ((body: Record<string, unknown>) => boolean);

const test = base.extend<{ createForm: CreateForm }>({
    createForm: async ({ request, baseURL, page }, use, testInfo) => {
        expect(["127.0.0.1", "localhost"]).toContain(
            new URL(baseURL!).hostname,
        );
        expect(["127.0.0.1", "localhost"]).toContain(
            new URL(API_BASE_URL).hostname,
        );
        page.setDefaultTimeout(15_000);
        await page.route("**/*", (route) => {
            const url = new URL(route.request().url());
            const trackingHost = [
                "google-analytics.com",
                "googletagmanager.com",
                "doubleclick.net",
                "facebook.com",
                "clarity.ms",
                "amplitude.com",
                "crisp.chat",
                "sentry.io",
            ].some(
                (host) =>
                    url.hostname === host || url.hostname.endsWith(`.${host}`),
            );
            return trackingHost ||
                (url.hostname === "www.google.com" &&
                    url.pathname.startsWith("/ccm/"))
                ? route.abort()
                : route.continue();
        });
        const login = await request.post(`${API_BASE_URL}/login`, {
            data: {
                email: "e2e@example.test",
                password: "Abcd@1234",
                remember: false,
            },
            headers: { Accept: "application/json" },
        });
        expect(login.ok(), await login.text()).toBe(true);
        const { token } = await login.json();
        const headers = {
            Accept: "application/json",
            Authorization: `Bearer ${token}`,
        };
        const workspaces = await request.get(
            `${API_BASE_URL}/open/workspaces`,
            { headers },
        );
        expect(workspaces.ok()).toBe(true);
        const workspaceId = (await workspaces.json())[0].id;
        const owned: OwnedForm[] = [];

        await use(async (properties, overrides = {}) => {
            const title = `Item workflow ${testInfo.testId} ${Date.now()}`;
            const response = await request.post(`${API_BASE_URL}/open/forms`, {
                headers,
                data: {
                    title,
                    workspace_id: workspaceId,
                    visibility: "public",
                    language: "he",
                    layout_rtl: true,
                    presentation_style: "classic",
                    theme: "default",
                    width: "centered",
                    size: "md",
                    border_radius: "small",
                    dark_mode: "auto",
                    color: "#3B82F6",
                    transparent_background: false,
                    uppercase_labels: false,
                    no_branding: false,
                    re_fillable: false,
                    re_fill_button_text: "מילוי נוסף",
                    submitted_text: "הטופס נשלח",
                    max_submissions_reached_text:
                        "לא ניתן לשלוח תגובות נוספות.",
                    editable_submissions_button_text: "עריכת התגובה",
                    auto_save: true,
                    enable_partial_submissions: false,
                    can_be_indexed: false,
                    use_captcha: false,
                    captcha_provider: "recaptcha",
                    seo_meta: {},
                    settings: {},
                    analytics: [],
                    tags: [],
                    properties,
                    ...overrides,
                },
            });
            expect(response.ok(), await response.text()).toBe(true);
            const { form } = await response.json();
            expect(form).toMatchObject({ title, workspace_id: workspaceId });
            expect(form.slug).toMatch(/^[a-z0-9-]+$/);
            owned.push({
                id: form.id,
                slug: form.slug,
                title,
                workspace_id: workspaceId,
            });
            return form;
        });

        if (!page.isClosed() && testInfo.status !== testInfo.expectedStatus) {
            await testInfo.attach("ui-state", {
                body: await page.locator("body").innerText({ timeout: 5_000 }),
                contentType: "text/plain",
            });
        }
        if (!page.isClosed()) await page.close();
        for (const form of owned) {
            const current = await request.get(
                `${API_BASE_URL}/open/forms/${form.slug}`,
                { headers },
            );
            expect(current.ok()).toBe(true);
            expect(await current.json()).toMatchObject(form);
            const submissions = await request.get(
                `${API_BASE_URL}/open/forms/${form.id}/submissions`,
                { headers },
            );
            expect(submissions.ok()).toBe(true);
            const answers = await submissions.json();
            expect(
                answers.data,
                "Do not delete a fixture containing unexpected submissions",
            ).toEqual([]);
            expect(answers.meta.total).toBe(0);
            expect(
                (
                    await request.delete(
                        `${API_BASE_URL}/open/forms/${form.id}`,
                        { headers },
                    )
                ).ok(),
            ).toBe(true);
            expect(
                (
                    await request.delete(
                        `${API_BASE_URL}/open/forms/${form.slug}/force`,
                        { headers },
                    )
                ).ok(),
            ).toBe(true);
        }
    },
});

test.setTimeout(180_000);

async function expectReadableWarning(
    warning: Locator,
    title: string,
    description: string,
) {
    await expect(warning).toBeVisible();
    const measurements = [];
    for (const value of [title, description]) {
        const text = warning.getByText(value, { exact: true });
        await settleColors(text);
        const measured = await measureRenderedTextContrast(text);
        measurements.push(measured);
        expect(
            measured.contrast,
            JSON.stringify(measured),
        ).toBeGreaterThanOrEqual(4.5);
    }
    await test.info().attach("warning-text-contrast", {
        body: JSON.stringify(measurements),
        contentType: "application/json",
    });
}

function allocationField(overrides: Field = {}): Field {
    return {
        id: "allocations",
        name: "רשימת פריטים",
        type: "repeater",
        width: "full",
        required: true,
        min_entries: 3,
        max_entries: 20,
        add_label: "הוספת סעיף תקציבי",
        repeater: {
            fields: [
                {
                    id: "category",
                    name: "סעיף תקציבי",
                    type: "select",
                    required: true,
                    select: {
                        options: Array.from({ length: 32 }, (_, index) => ({
                            name: `סעיף לבדיקה ${index + 1}`,
                        })),
                    },
                },
                {
                    id: "subcategory",
                    name: "תת סעיף תקציבי",
                    type: "select",
                    select: {
                        options: Array.from({ length: 6 }, (_, index) => ({
                            name: `תת סעיף ${index + 1}`,
                        })),
                    },
                },
                {
                    id: "amount",
                    name: "סכום החשבונית",
                    type: "number",
                    required: true,
                },
                { id: "notes", name: "הערות", type: "text" },
                {
                    id: "report",
                    name: "סכום לדוח",
                    type: "computed",
                    formula: "-{amount}",
                    hidden: true,
                    required: false,
                },
            ],
        },
        ...overrides,
    };
}

function itemList(page: Page | Frame) {
    return page.locator('[role="region"]').filter({
        has: page.locator('[data-repeater-cell="0-category"]'),
    });
}

async function waitForHydration(page: Page | Frame) {
    await page.waitForFunction(
        () => {
            const root = document.querySelector<
                HTMLElement & {
                    __vue_app__?: { $nuxt?: { isHydrating: boolean } };
                }
            >("#__nuxt");
            return root?.__vue_app__?.$nuxt?.isHydrating === false;
        },
        null,
        { timeout: 60_000 },
    );
    await page.waitForLoadState("networkidle");
}

async function openCellSelect(page: Page, cell: string) {
    const trigger = page
        .locator(`[data-repeater-cell="${cell}"]`)
        .locator('button[aria-haspopup="listbox"]');
    await trigger.click();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    const controls = await trigger.getAttribute("aria-controls");
    expect(controls).toBeTruthy();
    return page.locator(`[id="${controls}"]`);
}

async function chooseCategory(page: Page, item: number, value: string) {
    const listbox = await openCellSelect(page, `${item}-category`);
    await listbox.getByRole("option", { name: value, exact: true }).click();
    await expect(listbox).toBeHidden();
}

async function loginOwner(page: Page) {
    await page.goto("/login");
    await waitForHydration(page);
    const consent = page
        .getByRole("button", { name: /אישור הכול|accept all/i })
        .first();
    if (await consent.isVisible()) await consent.click();
    await expect(async () => {
        if (new URL(page.url()).pathname === "/home") return;
        for (const [name, value] of [
            ["email", "e2e@example.test"],
            ["password", "Abcd@1234"],
        ]) {
            const input = page.locator(`input[name="${name}"]`);
            await input.click();
            await input.fill("");
            await input.pressSequentially(value);
            await expect(input).toHaveValue(value);
        }
        await page.locator('form button[type="submit"]').first().click();
        await expect(page).toHaveURL(/\/home$/, { timeout: 10_000 });
    }).toPass({ timeout: 60_000 });
    await dismissTour(page);
}

async function dismissTour(page: Page) {
    const skipTour = page.locator(".formy-tour-skip").first();
    await skipTour
        .waitFor({ state: "visible", timeout: 10_000 })
        .then(async () => {
            await skipTour.click();
            await expect(page.locator(".driver-overlay")).toBeHidden();
        })
        .catch((error) => {
            if (!(error instanceof errors.TimeoutError)) throw error;
        });
}

async function openEditor(page: Page, slug: string) {
    await page.goto(`/forms/${slug}/edit`);
    await waitForHydration(page);
    await expect(page.locator('[data-tour="fields-list"]')).toBeVisible({
        timeout: 30_000,
    });
    await dismissTour(page);
}

async function openChildSettings(
    page: Page,
    slug: string,
    childId = "subcategory",
) {
    await openEditor(page, slug);
    const row = page
        .locator('[role="listitem"]')
        .filter({ hasText: "רשימת פריטים" })
        .first();
    await row.locator(".field-settings-button").click();
    const child = page.locator(`[data-repeater-child-id="${childId}"]`);
    await expect(child)
        .toBeVisible({ timeout: 30_000 })
        .catch(async (error) => {
            await test.info().attach("editor-state", {
                body: await page.locator("body").innerText(),
                contentType: "text/plain",
            });
            throw error;
        });
    await child.locator("button[aria-expanded]").first().click();
    return child;
}

function waitForEditorSave(
    page: Page,
    form: OwnedForm,
    marker: EditorSaveMatch,
) {
    return page.waitForResponse(
        (response) => {
            if (!["POST", "PUT", "PATCH"].includes(response.request().method()))
                return false;
            if (
                !response.url().includes(`/open/forms/${form.slug}`) &&
                !response.url().includes(`/open/forms/${form.id}`)
            )
                return false;
            const body = response.request().postDataJSON();
            return typeof marker === "function"
                ? marker(body)
                : JSON.stringify(body).includes(marker);
        },
        { timeout: 30_000 },
    );
}

async function attachScreenshot(name: string, target: Page | Locator) {
    const path = test.info().outputPath(`${name}.png`);
    await target.screenshot({ path });
    await test.info().attach(name, { path, contentType: "image/png" });
}

async function captureChildSettings(page: Page, child: Locator) {
    const context = page.locator("[data-repeater-child-context]");
    await expect(context).toContainText("רשימת פריטים");
    await expect(context).toContainText(
        await child.getByRole("textbox").first().inputValue(),
    );
    const anchors = [
        ["heading", child.locator("button[aria-expanded]").first()],
        ["choices", child.locator('[data-setting="allow_creation"]')],
        ["actions", child.locator("button").last()],
    ] as const;
    for (const [name, anchor] of anchors) {
        await anchor.evaluate((element) =>
            element.scrollIntoView({
                block: "center",
                inline: "nearest",
                behavior: "instant",
            }),
        );
        await expect(anchor).toBeInViewport({ ratio: 0.95 });
        await expect(context).toBeInViewport({ ratio: 1 });
        await attachScreenshot(`owner-child-${name}`, page);
    }
}

async function saveEditorChange(
    page: Page,
    form: OwnedForm,
    marker: EditorSaveMatch,
    action: () => Promise<unknown>,
) {
    const [saved] = await Promise.all([
        waitForEditorSave(page, form, marker),
        action(),
    ]);
    expect(saved.ok(), await saved.text()).toBe(true);
    return saved;
}

async function clickSwitchTouchTarget(page: Page, control: Locator) {
    await expect(control).toBeEnabled();
    await expect(control).not.toBeChecked();
    await settleColors(control);
    await control.evaluate((element) =>
        element.scrollIntoView({
            block: "center",
            inline: "nearest",
            behavior: "instant",
        }),
    );
    await control.scrollIntoViewIfNeeded();
    const target = await control.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const pseudo = getComputedStyle(element, "::before");
        const point = {
            x: rect.x + rect.width / 2,
            y: rect.y + rect.height / 2 - 20,
        };
        const hit = document.elementFromPoint(point.x, point.y);
        return {
            point,
            width: parseFloat(pseudo.width),
            height: parseFloat(pseudo.height),
            hit: element.contains(hit),
            hitElement: hit?.outerHTML.slice(0, 600),
        };
    });
    expect(target.width).toBeGreaterThanOrEqual(44);
    expect(target.height).toBeGreaterThanOrEqual(44);
    expect(target.hit, JSON.stringify(target)).toBe(true);
    await page.mouse.click(target.point.x, target.point.y);
    await expect(control).toBeChecked();
}

async function checkboxTouchTarget(control: Locator) {
    await control.evaluate((element) =>
        element.scrollIntoView({
            block: "center",
            inline: "nearest",
            behavior: "instant",
        }),
    );
    await control.scrollIntoViewIfNeeded();
    return control.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const label = Array.from(document.querySelectorAll("label")).find(
            (label) => label.htmlFor === element.id,
        );
        let root = element.parentElement;
        while (root && label && !root.contains(label))
            root = root.parentElement;
        if (!root || !label)
            throw new Error("Missing the checkbox's associated label");
        const row = root.getBoundingClientRect();
        const point = { x: rect.x + rect.width / 2, y: row.y + 2 };
        const hit = document.elementFromPoint(point.x, point.y);
        return {
            point,
            width: row.width,
            height: row.height,
            hit:
                element.contains(hit) ||
                hit?.closest("label")?.control === element,
        };
    });
}

async function checkCheckboxTouchTarget(page: Page, control: Locator) {
    await expect(control).not.toBeChecked();
    const target = await checkboxTouchTarget(control);
    expect(target.width).toBeGreaterThanOrEqual(44);
    expect(target.height).toBeGreaterThanOrEqual(44);
    expect(target.hit).toBe(true);
    await page.mouse.click(target.point.x, target.point.y);
    await expect(control).toBeChecked();
}

function waitForMovedFieldSave(
    page: Page,
    form: OwnedForm,
    scope: "form" | "item",
) {
    return page.waitForResponse(
        (response) => {
            if (!["POST", "PUT", "PATCH"].includes(response.request().method()))
                return false;
            if (
                !response.url().includes(`/open/forms/${form.slug}`) &&
                !response.url().includes(`/open/forms/${form.id}`)
            )
                return false;
            const fields = response.request().postDataJSON()?.properties;
            if (!Array.isArray(fields)) return false;
            const topLevel = fields.some((field) => field.id === "movable");
            const nested = fields.some(
                (field) =>
                    field.id === "allocations" &&
                    field.repeater?.fields?.some(
                        (child) => child.id === "movable",
                    ),
            );
            return scope === "item" ? nested && !topLevel : topLevel && !nested;
        },
        { timeout: 30_000 },
    );
}

async function saveFieldMove<T>(
    page: Page,
    form: OwnedForm,
    scope: "form" | "item",
    action: () => Promise<T>,
) {
    const [saved, result] = await Promise.all([
        waitForMovedFieldSave(page, form, scope),
        action(),
    ]);
    expect(saved.ok(), await saved.text()).toBe(true);
    return { saved, result };
}

async function expectMovedChildFocus(page: Page) {
    const child = page.locator(
        '[data-repeater-id="allocations"] [data-repeater-child-id="movable"]',
    );
    await expect(child).toBeVisible();
    await expect(
        child.locator("button[aria-expanded]").first(),
    ).toHaveAttribute("aria-expanded", "true");
    await expect
        .poll(() =>
            child.evaluate((element) =>
                element.contains(document.activeElement),
            ),
        )
        .toBe(true);
    const context = page.locator("[data-repeater-child-context]");
    await expect(context).toContainText(
        await child.getByRole("textbox").first().inputValue(),
    );
    await expect(context).toBeInViewport({ ratio: 1 });
    return child;
}

async function closeModalFieldInspector(page: Page) {
    const scrim = page.locator(".editor-sidebar-scrim");
    if (!(await scrim.isVisible())) return;
    await page
        .locator(".sidebar-container")
        .getByRole("button", { name: "סגירה", exact: true })
        .click();
    await expect(scrim).toBeHidden();
}

async function historyAction(page: Page, name: "ביטול פעולה" | "ביצוע מחדש") {
    await closeModalFieldInspector(page);
    const navbar = page.locator(".form-editor-navbar");
    const button = navbar.getByRole("button", { name, exact: true });
    if (await button.isVisible()) {
        await button.click();
        return;
    }
    await navbar
        .getByRole("button", { name: "פעולות נוספות", exact: true })
        .click();
    await page.getByRole("menuitem", { name, exact: true }).click();
}

async function mockGoogleSettings(page: Page, form: OwnedForm) {
    const spreadsheetId = "formy_browser_fixture_00000001";
    const spreadsheetName = "דוח הוצאות והקצאות תקציב – Finance 2026/09";
    const sheetName = "פריטי בדיקה – September 2026";
    const folderName = "חשבוניות והוצאות לבדיקה";
    const provider = {
        id: 9003,
        provider: "google",
        email: "finance@example.test",
        scopes: ["https://www.googleapis.com/auth/drive.file"],
    };
    let inventoryFailure = false;
    const saves: Record<string, unknown>[] = [];
    const removalRequests: string[] = [];
    const sheetsData: Record<string, unknown> = {
        url: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
        spreadsheet_id: spreadsheetId,
        spreadsheet_name: spreadsheetName,
        sheet_id: 0,
        sheet_name: sheetName,
        setup_status: "ready",
        row_mode: "items",
        repeater_field_id: "allocations",
        item_header_style: "field",
        show_technical_columns: false,
        attachment_link_mode: "formy",
        columns: [],
    };
    const sheetsSummary: Record<string, number> = {};
    const sheets = {
        id: 9001,
        form_id: form.id,
        integration_id: "google_sheets",
        raw_integration_id: "google_sheets_v2",
        status: "active",
        oauth_id: provider.id,
        provider,
        data: sheetsData,
        sheets_capabilities: { column_removal: true },
        sheets_delivery_summary: sheetsSummary,
    };
    const inventory = {
        available: true,
        sources: [
            {
                id: 9002,
                eligible: true,
                account_label: provider.email,
                folder_label: folderName,
                folder_path: "2026/{חודש}",
            },
        ],
    };

    await page.route(
        /^https:\/\/(?:[^/]+\.)?(?:googleapis\.com|google\.com|googleusercontent\.com)\//,
        (route) => route.abort(),
    );
    await page.route("**/open/providers", (route) =>
        route.fulfill({ json: [provider] }),
    );
    await page.route(`**/open/forms/${form.id}/integrations`, (route) =>
        route.fulfill({ json: [sheets] }),
    );
    await page.route(
        `**/open/forms/${form.id}/integrations/${sheets.id}`,
        async (route) => {
            expect(route.request().method()).toBe("PUT");
            const payload = route.request().postDataJSON();
            expect(payload.integration_id).toBe("google_sheets");
            saves.push(payload);
            sheets.data = { ...sheets.data, ...payload.data };
            await route.fulfill({
                json: { form_integration: sheets, message: "החיבור נשמר." },
            });
        },
    );
    await page.route(
        `**/open/forms/${form.id}/integrations/google-sheets/link-options`,
        (route) =>
            inventoryFailure
                ? route.fulfill({
                      status: 503,
                      json: { message: "תקלה זמנית בבדיקה המקומית." },
                  })
                : route.fulfill({ json: inventory }),
    );
    await page.route(
        `**/open/forms/${form.id}/integrations/${sheets.id}/sheets-columns/*`,
        (route) => {
            if (route.request().method() !== "GET") {
                removalRequests.push(route.request().url());
                return route.fulfill({
                    status: 409,
                    json: { message: "פעולת Google אינה מופעלת בבדיקת הממשק." },
                });
            }
            return route.fulfill({
                json: {
                    preflight: {
                        spreadsheet_id: spreadsheetId,
                        spreadsheet_name: spreadsheetName,
                        sheet_id: 0,
                        sheet_name: sheetName,
                        confirmation: "synthetic-ui-confirmation",
                        technical: [
                            {
                                id: "submission",
                                name: "מזהה תגובה",
                                letter: "A",
                            },
                            { id: "item", name: "מספר פריט", letter: "B" },
                        ],
                    },
                },
            });
        },
    );

    return {
        saves,
        removalRequests,
        spreadsheetName,
        sheetName,
        url: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit#gid=0`,
        failInventory(value: boolean) {
            inventoryFailure = value;
        },
        delivery(status: "waiting" | "unavailable") {
            sheets.sheets_delivery_summary = { [`drive_${status}`]: 1 };
        },
    };
}

const layouts = [
    {
        width: 1280,
        height: 900,
        presentation: "classic",
        dark: false,
        embedded: false,
    },
    {
        width: 390,
        height: 844,
        presentation: "classic",
        dark: false,
        embedded: false,
    },
    {
        width: 1024,
        height: 900,
        presentation: "focused",
        dark: true,
        embedded: false,
    },
    {
        width: 390,
        height: 844,
        presentation: "classic",
        dark: true,
        embedded: true,
    },
];

for (const layout of layouts) {
    const viewport = { width: layout.width, height: layout.height };
    test(`RTL items stay on one row: ${layout.presentation}, ${viewport.width}px, ${layout.embedded ? "embedded" : "page"}`, async ({
        page,
        createForm,
        baseURL,
    }) => {
        await page.setViewportSize(viewport);
        await page.emulateMedia({
            colorScheme: layout.dark ? "dark" : "light",
        });
        const form = await createForm([allocationField()], {
            presentation_style: layout.presentation,
        });
        let surface: Page | Frame = page;
        if (layout.embedded) {
            const url = new URL(`/forms/${form.slug}`, baseURL).toString();
            await page.setContent(
                `<style>html,body{margin:0;height:100%;width:100%}iframe{display:block;border:0;width:100%;height:100%}</style><iframe title="טופס לבדיקה" src="${url}"></iframe>`,
            );
            const element = await page.locator("iframe").elementHandle();
            const frame = await element?.contentFrame();
            if (!frame)
                throw new Error(
                    "The owned test form must load inside its iframe",
                );
            surface = frame;
        } else {
            await page.goto(`/forms/${form.slug}`);
        }
        await waitForHydration(surface);
        const list = itemList(surface);
        await expect(list).toBeVisible({ timeout: 60_000 });
        const items = list.locator(':scope > [role="group"]');
        await expect(items).toHaveCount(3);

        const geometry = await list.evaluate((element) => ({
            width: element.clientWidth,
            scrollWidth: element.scrollWidth,
            viewport: document.documentElement.clientWidth,
            pageWidth: document.documentElement.scrollWidth,
            direction: getComputedStyle(element).direction,
            items: Array.from(element.children).map((child) => {
                const rect = child.getBoundingClientRect();
                return { x: rect.x, y: rect.y, width: rect.width };
            }),
        }));
        expect(geometry.direction).toBe("rtl");
        expect(geometry.pageWidth).toBeLessThanOrEqual(geometry.viewport + 1);
        expect(
            new Set(geometry.items.map((item) => Math.round(item.x))).size,
        ).toBe(3);
        for (const item of geometry.items) {
            expect(Math.abs(item.y - geometry.items[0].y)).toBeLessThanOrEqual(
                1,
            );
            expect(item.width).toBeGreaterThanOrEqual(200);
        }

        await surface
            .getByRole("button", { name: "הוספת סעיף תקציבי", exact: true })
            .click();
        await expect(items).toHaveCount(4);
        await expect
            .poll(() =>
                surface
                    .locator('[data-repeater-cell="3-category"]')
                    .evaluate((element) =>
                        element.contains(document.activeElement),
                    ),
            )
            .toBe(true);
        await expect
            .poll(() =>
                list.evaluate(
                    (element) => element.scrollWidth > element.clientWidth,
                ),
            )
            .toBe(true);
        await list.focus();
        await page.keyboard.press("Home");
        await expect
            .poll(() => list.evaluate((element) => element.scrollLeft))
            .toBe(0);
        const nextItem = surface.getByRole("button", {
            name: "לפריט הבא",
            exact: true,
        });
        const previousItem = surface.getByRole("button", {
            name: "לפריט הקודם",
            exact: true,
        });
        await expect(previousItem).toBeDisabled();
        await expect(nextItem).toBeEnabled();
        await nextItem.scrollIntoViewIfNeeded();
        expect((await nextItem.boundingBox())?.height).toBeGreaterThanOrEqual(
            44,
        );
        const pageScrollBefore = await surface.evaluate(() => window.scrollY);
        await nextItem.click();
        await expect
            .poll(() => list.evaluate((element) => element.scrollLeft))
            .toBeLessThan(0);
        await expect(nextItem).toBeFocused();
        await expect(previousItem).toBeEnabled();
        expect(await surface.evaluate(() => window.scrollY)).toBe(
            pageScrollBefore,
        );
        await list.focus();
        await page.keyboard.press("End");
        await expect
            .poll(() => list.evaluate((element) => element.scrollLeft))
            .toBeLessThan(0);
        await expect(nextItem).toBeDisabled();
        expect(
            await surface.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(viewport.width + 1);
        expect(
            await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(viewport.width + 1);
        await attachScreenshot("respondent-item-list", list.locator(".."));
    });
}

test("conditional item choices stay independent and restore only the active filling session", async ({
    page,
    createForm,
}) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const form = await createForm([
        allocationField({
            min_entries: 2,
            repeater: {
                fields: [
                    {
                        id: "category",
                        name: "סעיף תקציבי",
                        type: "select",
                        required: true,
                        select: {
                            options: [
                                { name: "סעיף לבדיקה 1" },
                                { name: "סעיף לבדיקה 2" },
                            ],
                        },
                    },
                    {
                        id: "subcategory",
                        name: "תת סעיף תקציבי",
                        type: "select",
                        required: true,
                        allow_creation: true,
                        select: { options: [{ name: "תת סעיף קיים" }] },
                        show_when: {
                            version: 1,
                            conditions: {
                                operatorIdentifier: "and",
                                children: [
                                    {
                                        identifier: "category",
                                        value: {
                                            operator: "equals",
                                            value: "סעיף לבדיקה 1",
                                            property_meta: {
                                                id: "category",
                                                type: "select",
                                                scope: "item",
                                                repeater_id: "allocations",
                                            },
                                        },
                                    },
                                ],
                            },
                        },
                    },
                ],
            },
        }),
    ]);
    await page.goto(`/forms/${form.slug}`);
    await waitForHydration(page);
    const firstSubcategory = page.locator(
        '[data-repeater-cell="0-subcategory"]',
    );
    const secondSubcategory = page.locator(
        '[data-repeater-cell="1-subcategory"]',
    );
    await expect(firstSubcategory).toHaveCount(0);
    await expect(secondSubcategory).toHaveCount(0);

    await chooseCategory(page, 0, "סעיף לבדיקה 1");
    await expect(firstSubcategory).toBeVisible();
    await chooseCategory(page, 1, "סעיף לבדיקה 2");
    await expect(secondSubcategory).toHaveCount(0);

    const subcategoryChoices = await openCellSelect(page, "0-subcategory");
    await subcategoryChoices.getByRole("textbox").fill("תת סעיף חדש לבדיקה");
    await subcategoryChoices
        .getByRole("option")
        .filter({ hasText: "תת סעיף חדש לבדיקה" })
        .click();
    await expect(subcategoryChoices).toBeHidden();
    await expect(firstSubcategory).toContainText("תת סעיף חדש לבדיקה");
    await chooseCategory(page, 0, "סעיף לבדיקה 2");
    await expect(firstSubcategory).toHaveCount(0);
    await chooseCategory(page, 0, "סעיף לבדיקה 1");
    await expect(firstSubcategory).toContainText("תת סעיף חדש לבדיקה");
    await expect(secondSubcategory).toHaveCount(0);

    await chooseCategory(page, 0, "סעיף לבדיקה 2");
    await expect
        .poll(() =>
            page.evaluate(() => {
                const drafts = Object.values(localStorage).filter((value) =>
                    value.includes("allocations"),
                );
                return (
                    drafts.length > 0 &&
                    drafts.every(
                        (value) => !value.includes("תת סעיף חדש לבדיקה"),
                    )
                );
            }),
        )
        .toBe(true);
    await page.reload();
    await waitForHydration(page);
    await chooseCategory(page, 0, "סעיף לבדיקה 1");
    await expect(firstSubcategory).not.toContainText("תת סעיף חדש לבדיקה");
});

test("phone-based item conditions use the visible number without changing the phone input", async ({
    page,
    createForm,
}) => {
    const form = await createForm([
        { id: "contact", name: "טלפון ליצירת קשר", type: "phone_number" },
        allocationField({
            min_entries: 1,
            repeater: {
                fields: [
                    { id: "anchor", name: "פרטי הפריט", type: "text" },
                    {
                        id: "detail", name: "פרטים נוספים", type: "text", required: true,
                        show_when: {
                            version: 1,
                            conditions: {
                                identifier: "contact",
                                value: {
                                    property_meta: { id: "contact", type: "phone_number", scope: "form" },
                                    operator: "starts_with", value: "+97250",
                                },
                            },
                        },
                    },
                ],
            },
        }),
    ]);
    await page.goto(`/forms/${form.slug}`);
    await waitForHydration(page);
    const phone = page.getByRole("textbox", { name: "טלפון ליצירת קשר", exact: true });
    const detail = page.locator('[data-repeater-cell="0-detail"]');
    await expect(detail).toHaveCount(0);
    await phone.fill("0501234567");
    await expect(detail).toBeVisible();
    await detail.getByRole("textbox").fill("פרטים שנשמרים בזמן המילוי");
    await phone.fill("0521234567");
    await expect(detail).toHaveCount(0);
    await phone.fill("0501234567");
    await expect(detail.getByRole("textbox")).toHaveValue("פרטים שנשמרים בזמן המילוי");
    await expect(phone).toHaveValue(/0?501234567/);
});

test("inactive-only items keep keyboard focus through add, remove and undo", async ({
    page,
    createForm,
}) => {
    await page.setViewportSize({ width: 390, height: 900 });
    const form = await createForm([
        {
            id: "mode",
            name: "להוסיף פרטים?",
            type: "select",
            select: { options: [{ name: "כן" }, { name: "לא" }] },
        },
        allocationField({
            required: false,
            min_entries: 1,
            add_label: "הוספת פריט",
            repeater: {
                fields: [
                    {
                        id: "detail",
                        name: "פרטים נוספים",
                        type: "text",
                        show_when: {
                            version: 1,
                            conditions: {
                                operatorIdentifier: "and",
                                children: [
                                    {
                                        identifier: "mode",
                                        value: {
                                            operator: "equals",
                                            value: "כן",
                                            property_meta: {
                                                id: "mode",
                                                type: "select",
                                                scope: "form",
                                            },
                                        },
                                    },
                                ],
                            },
                        },
                    },
                ],
            },
        }),
    ]);
    await page.goto(`/forms/${form.slug}`);
    await waitForHydration(page);
    const chooseMode = async (value: string) => {
        const trigger = page.locator(
            '#block-mode button[aria-haspopup="listbox"]',
        );
        await trigger.click();
        const controls = await trigger.getAttribute("aria-controls");
        const listbox = page.locator(`[id="${controls}"]`);
        await listbox.getByRole("option", { name: value, exact: true }).click();
        await expect(listbox).toBeHidden();
    };
    await chooseMode("כן");
    await page
        .locator('[data-repeater-cell="0-detail"] input')
        .fill("תשובה זמנית לשחזור");
    await chooseMode("לא");
    await expect(page.locator("[data-repeater-cell]")).toHaveCount(0);
    const list = page.locator('[id="allocations-items"]');
    const entries = list.locator(':scope > [role="group"]');
    await page.getByRole("button", { name: "הוספת פריט", exact: true }).click();
    await expect(entries).toHaveCount(2);
    await expect(entries.nth(1)).toBeFocused();
    await entries.first().getByRole("button").click();
    await expect(entries).toHaveCount(1);
    await expect(entries.first()).toBeFocused();
    await page
        .getByRole("button", { name: "ביטול המחיקה", exact: true })
        .click();
    await expect(entries).toHaveCount(2);
    await expect(entries.first()).toBeFocused();
    await chooseMode("כן");
    await expect(
        page.locator('[data-repeater-cell="0-detail"] input'),
    ).toHaveValue("תשובה זמנית לשחזור");
});

for (const { width, height, scale } of [
    { width: 1280, height: 900, scale: 1 },
    { width: 390, height: 900, scale: 1 },
    { width: 640, height: 450, scale: 2 },
]) {
    test.describe(`owner input profile ${width}px at ${scale * 100}% equivalent scale`, () => {
        test.use({
            viewport: { width, height },
            isMobile: width === 390,
            hasTouch: width === 390,
            deviceScaleFactor: scale,
        });
        test(`child settings and conditions survive real save and reload at ${width}px`, async ({
            page,
            createForm,
        }) => {
            await page.setViewportSize({ width, height });
            const form = await createForm([
                {
                    id: "invoice_reference",
                    name: "מספר החשבונית לצורך התאמה לדוח – Invoice 2026/09",
                    type: "number",
                },
                allocationField(),
            ]);
            await loginOwner(page);
            let child = await openChildSettings(page, form.slug);
            await saveEditorChange(page, form, '"allow_creation":true', () =>
                clickSwitchTouchTarget(
                    page,
                    child
                        .locator('[data-setting="allow_creation"]')
                        .getByRole("switch"),
                ),
            );
            child = await openChildSettings(page, form.slug);
            await expect(
                child
                    .locator('[data-setting="allow_creation"]')
                    .getByRole("switch"),
            ).toBeChecked();

            const secondChoice = child.getByRole("button", {
                name: "סידור האפשרות ״תת סעיף 2״",
                exact: true,
            });
            await secondChoice.focus();
            await page.keyboard.press("Enter");
            await expect(
                page.getByRole("menuitem", { name: "הזזה למעלה", exact: true }),
            ).toBeVisible();
            await saveEditorChange(
                page,
                form,
                (body) => {
                    const fields = body.properties;
                    return (
                        Array.isArray(fields) &&
                        fields
                            .find((field) => field.id === "allocations")
                            ?.repeater?.fields?.find(
                                (field) => field.id === "subcategory",
                            )?.select?.options?.[0]?.name === "תת סעיף 2"
                    );
                },
                async () => {
                    await page
                        .getByRole("menuitem", {
                            name: "הזזה למעלה",
                            exact: true,
                        })
                        .focus();
                    await page.keyboard.press("Enter");
                },
            );
            await expect(secondChoice).toBeFocused();
            const choiceSize = await secondChoice.boundingBox();
            expect(choiceSize?.width).toBeGreaterThanOrEqual(44);
            expect(choiceSize?.height).toBeGreaterThanOrEqual(44);
            const deleteChoice = child.getByRole("button", {
                name: "מחיקת האפשרות ״תת סעיף 2״",
                exact: true,
            });
            expect(
                (await deleteChoice.boundingBox())?.width,
            ).toBeGreaterThanOrEqual(44);
            expect(
                (await deleteChoice.boundingBox())?.height,
            ).toBeGreaterThanOrEqual(44);
            child = await openChildSettings(page, form.slug);
            await expect(
                child.locator('input[name$="-option-0-name"]'),
            ).toHaveValue("תת סעיף 2");
            if (width === 390) {
                expect(
                    await page.evaluate(
                        () => matchMedia("(pointer: coarse)").matches,
                    ),
                ).toBe(true);
                const sizes = await child
                    .locator(
                        'input[type="text"], input[type="number"], textarea',
                    )
                    .evaluateAll((elements) =>
                        elements
                            .filter(
                                (element) =>
                                    element.getClientRects().length > 0,
                            )
                            .map((element) =>
                                parseFloat(getComputedStyle(element).fontSize),
                            ),
                    );
                expect(sizes.length).toBeGreaterThan(0);
                expect(Math.min(...sizes)).toBeGreaterThanOrEqual(16);
            }

            const required = child.getByRole("checkbox", {
                name: "שדה חובה",
                exact: true,
            });
            await checkCheckboxTouchTarget(page, required);
            await checkCheckboxTouchTarget(
                page,
                child.getByRole("checkbox", {
                    name: "הסתרה מהמשיבים",
                    exact: true,
                }),
            );
            await expect(required).not.toBeChecked();
            await expect(required).toBeDisabled();
            await child
                .getByRole("checkbox", { name: "הסתרה מהמשיבים", exact: true })
                .uncheck();
            await expect(required).toBeEnabled();
            await expect(required).not.toBeChecked();

            await child
                .getByRole("button", { name: "הצגה לפי תשובה", exact: true })
                .click();
            const source = child.locator('[aria-label="בחירת שדה…"]');
            await source.click();
            await expect(
                page.getByText("באותו פריט", { exact: true }),
            ).toBeVisible();
            await expect(
                page.getByText("בשאר הטופס", { exact: true }),
            ).toBeVisible();
            await attachScreenshot("owner-source-picker", page);
            await page
                .getByRole("option", { name: "סעיף תקציבי", exact: true })
                .click();
            await expect(
                page
                    .locator('[role="option"]')
                    .filter({ hasText: "סעיף תקציבי" }),
            ).toBeHidden();
            const conditionValue = child.locator(
                'button[id^="condition-value-"]',
            );
            await conditionValue.click();
            await page
                .getByRole("option", { name: "סעיף לבדיקה 1", exact: true })
                .click();
            await attachScreenshot("owner-condition-editor", page);
            await saveEditorChange(page, form, '"scope":"item"', () =>
                child
                    .getByRole("button", { name: "שמירת התנאי", exact: true })
                    .click(),
            );
            child = await openChildSettings(page, form.slug);
            await expect(child).toContainText("סעיף לבדיקה 1");
            await expect(
                child.getByRole("checkbox", {
                    name: "הסתרה מהמשיבים",
                    exact: true,
                }),
            ).toBeDisabled();
            expect(
                await page.evaluate(() => document.documentElement.scrollWidth),
            ).toBeLessThanOrEqual(width + 1);
            await captureChildSettings(page, child);

            await page.goto(`/forms/${form.slug}`);
            await waitForHydration(page);
            await expect(
                page.locator('[data-repeater-cell="0-subcategory"]'),
            ).toHaveCount(0);
            await chooseCategory(page, 0, "סעיף לבדיקה 1");
            await expect(
                page.locator('[data-repeater-cell="0-subcategory"]'),
            ).toBeVisible();
            await expect(
                page.locator('[data-repeater-cell="1-subcategory"]'),
            ).toHaveCount(0);
        });

        test(`a failed child save retains the choice and offers a working retry at ${width}px`, async ({
            page,
            createForm,
        }) => {
            await page.setViewportSize({ width, height });
            const form = await createForm([allocationField()]);
            await loginOwner(page);
            let child = await openChildSettings(page, form.slug);
            let rejectSaves = true;
            await page.route(
                new RegExp(
                    `/open/forms/(?:${form.slug}|${form.id})(?:\\?.*)?$`,
                ),
                (route) => {
                    const request = route.request();
                    if (
                        rejectSaves &&
                        ["POST", "PUT", "PATCH"].includes(request.method()) &&
                        request.postData()?.includes('"allow_creation":true')
                    ) {
                        return route.fulfill({
                            status: 503,
                            json: {
                                message: "תקלה זמנית בשמירה בבדיקה המקומית.",
                            },
                        });
                    }
                    return route.continue();
                },
            );
            const choice = child
                .locator('[data-setting="allow_creation"]')
                .getByRole("switch");
            const [failed] = await Promise.all([
                waitForEditorSave(page, form, '"allow_creation":true'),
                choice.click(),
            ]);
            expect(failed.status()).toBe(503);
            await expect(choice).toBeChecked();
            const retry = page
                .locator(".form-editor-navbar")
                .getByRole("button", { name: /לא הצלחנו לשמור/ });
            await expect(retry).toBeVisible({ timeout: 30_000 });
            await attachScreenshot("owner-save-failure", page);
            await closeModalFieldInspector(page);
            rejectSaves = false;
            await saveEditorChange(page, form, '"allow_creation":true', () =>
                retry.click(),
            );
            await expect(retry).toHaveCount(0);
            child = await openChildSettings(page, form.slug);
            await expect(
                child
                    .locator('[data-setting="allow_creation"]')
                    .getByRole("switch"),
            ).toBeChecked();
        });
    });
}

test("Duplicating a configured list preserves its own conditions after save and reload", async ({
    page,
    createForm,
}) => {
    const group = allocationField();
    const showWhen = {
        version: 1,
        conditions: {
            operatorIdentifier: "and",
            children: [{
                identifier: "category",
                value: {
                    operator: "equals",
                    value: "סעיף לבדיקה 1",
                    property_meta: {
                        id: "category",
                        type: "select",
                        scope: "item",
                        repeater_id: "allocations",
                    },
                },
            }],
        },
    };
    const form = await createForm([{
        ...group,
        repeater: {
            ...group.repeater,
            fields: group.repeater.fields.map(field => field.id === "subcategory"
                ? { ...field, show_when: showWhen }
                : field),
        },
    }]);
    await loginOwner(page);
    await openChildSettings(page, form.slug);
    await page.getByRole("button", {
        name: "פעולות על כל הרשימה ״רשימת פריטים״",
        exact: true,
    }).click();
    await expect(page.getByText("פעולות על כל הרשימה ״רשימת פריטים״", { exact: true })).toBeVisible();
    const saved = await saveEditorChange(
        page,
        form,
        body => Array.isArray(body.properties) && body.properties.filter(field => field.type === "repeater").length === 2,
        () => page.getByRole("menuitem").filter({
            has: page.getByText("שכפול", { exact: true }),
        }).click(),
    );
    const savedForm = (await saved.json()).form;
    const copied = savedForm.properties.find(field => field.type === "repeater" && field.id !== "allocations");
    expect(copied).toBeDefined();
    const original = savedForm.properties.find(field => field.id === "allocations");
    expect(original.repeater.fields[1].show_when.conditions.children[0].value.property_meta.repeater_id).toBe("allocations");
    expect(copied.repeater.fields[1].show_when.conditions.children[0].value.property_meta.repeater_id).toBe(copied.id);
    expect(copied.repeater.fields.find(field => field.id === "report").formula).toBe("-{amount}");
    await openEditor(page, form.slug);
    const row = page.locator('[role="listitem"]').filter({ hasText: copied.name }).first();
    await row.locator(".field-settings-button").click();
    const child = page.locator('[data-repeater-child-id="subcategory"]');
    await child.locator("button[aria-expanded]").first().click();
    await expect(child).toContainText("סעיף לבדיקה 1");
    await expect(child).not.toContainText("התנאי אינו שלם");
});

for (const width of [1280, 390]) {
    test.describe(`Google settings input profile ${width}px`, () => {
        test.use({ isMobile: width === 390, hasTouch: width === 390 });
        test(`Google Sheets destinations, Drive choices and recovery are usable at ${width}px`, async ({
            page,
            createForm,
        }) => {
            await page.setViewportSize({ width, height: 900 });
            const form = await createForm([allocationField()]);
            const fixture = await mockGoogleSettings(page, form);
            await loginOwner(page);
            await page.goto(`/forms/${form.slug}/show/integrations`);
            await waitForHydration(page);
            const trigger = page
                .getByTestId("integration-settings-trigger")
                .filter({ hasText: "Google Sheets" });
            await expect(trigger).toBeVisible();
            const cardLink = page.getByRole("link", {
                name: "פתיחת הגיליון",
                exact: true,
            });
            await expect(cardLink).toBeVisible();
            await expect(cardLink).toHaveAttribute("href", fixture.url);
            await expect(
                page.getByText(fixture.spreadsheetName, { exact: true }),
            ).toBeVisible();
            await cardLink.scrollIntoViewIfNeeded();
            await attachScreenshot("sheets-destination-card", page);

            await trigger.click();
            const settings = page.getByRole("dialog", {
                name: /Google Sheets/,
            });
            const destination = settings.getByTestId("sheets-open-destination");
            await expect(destination).toHaveAttribute("href", fixture.url);
            await destination.scrollIntoViewIfNeeded();
            await attachScreenshot("sheets-destination-settings", page);
            const fileLinks = settings.getByTestId("sheets-file-links");
            const mode = fileLinks
                .getByTestId("sheets-file-link-mode")
                .locator("[aria-haspopup=listbox]");
            await expect(mode).toContainText("הקובץ בפורמי");
            await mode.click();
            const folderOption = page.getByRole("option", {
                name: "התיקייה ב-Google Drive",
                exact: true,
            });
            await expect(folderOption).toBeVisible();
            await folderOption.scrollIntoViewIfNeeded();
            if (width === 390) {
                expect
                    .soft((await folderOption.boundingBox())?.height)
                    .toBeGreaterThanOrEqual(44);
            }
            await attachScreenshot("sheets-link-choices", page);
            await folderOption.click();
            await expect(fileLinks).toContainText("finance@example.test");
            await fileLinks
                .getByTestId("sheets-drive-source")
                .scrollIntoViewIfNeeded();
            await attachScreenshot("sheets-drive-source", page);
            const [saved] = await Promise.all([
                page.waitForResponse(
                    (response) =>
                        response.request().method() === "PUT" &&
                        response.url().endsWith(`/integrations/9001`),
                ),
                settings
                    .getByRole("button", { name: "שמירה", exact: true })
                    .click(),
            ]);
            expect(saved.ok()).toBe(true);
            await expect(settings).toHaveCount(0);
            expect(fixture.saves).toHaveLength(1);
            expect(fixture.saves[0]).toMatchObject({
                data: {
                    row_mode: "items",
                    repeater_field_id: "allocations",
                    attachment_link_mode: "drive_folder",
                    drive_integration_id: 9002,
                },
            });

            fixture.delivery("waiting");
            await page.reload();
            await waitForHydration(page);
            await trigger.click();
            await expect(mode).toContainText("התיקייה ב-Google Drive");
            const delivery = fileLinks.getByTestId(
                "sheets-file-links-delivery",
            );
            await expect(delivery).toContainText(
                "ממתינים לאימות הקבצים ב-Drive",
            );
            await delivery.scrollIntoViewIfNeeded();
            await attachScreenshot("sheets-waiting-for-drive", page);

            fixture.failInventory(true);
            const refresh = fileLinks.getByTestId("sheets-drive-refresh");
            await refresh.click();
            await expect(fileLinks).toContainText(
                "לא ניתן לטעון את אפשרויות הקישורים",
            );
            await expect(mode).toBeDisabled();
            await mode.scrollIntoViewIfNeeded();
            await expectReadableWarning(
                fileLinks.getByTestId("sheets-source-load-warning"),
                he.integrations.google_sheets.file_links_load_error,
                he.integrations.google_sheets.file_links_load_error_help,
            );
            await attachScreenshot("sheets-source-load-failure", page);
            fixture.failInventory(false);
            await refresh.click();
            await expect(mode).toBeEnabled();
            await expect(mode).toContainText("התיקייה ב-Google Drive");

            await settings.getByTestId("sheets-removal-preflight").click();
            const confirmation = page.getByRole("dialog").filter({
                has: page.getByTestId("sheets-removal-confirm"),
            });
            const remove = confirmation.getByTestId("sheets-removal-confirm");
            await expect(remove).toBeDisabled();
            await expect(confirmation).toContainText(fixture.spreadsheetName);
            await expect(confirmation).toContainText(fixture.sheetName);
            await expect(confirmation).toContainText("מזהה תגובה");
            await expect(confirmation).toContainText("מספר פריט");
            const acknowledgement = confirmation.getByRole("checkbox");
            if (width === 390) {
                const target = await checkboxTouchTarget(acknowledgement);
                expect.soft(target.height).toBeGreaterThanOrEqual(44);
                expect.soft(target.hit).toBe(true);
            }
            await acknowledgement.check();
            await expect(remove).toBeEnabled();
            await expectReadableWarning(
                confirmation.getByTestId("sheets-removal-warning"),
                he.integrations.google_sheets.removal_formula_title,
                he.integrations.google_sheets.removal_formula_help,
            );
            await attachScreenshot("sheets-removal-confirmation", page);
            await confirmation.getByRole("button", { name: /חזרה/ }).click();
            expect(fixture.removalRequests).toEqual([]);
            await settings
                .getByRole("button", { name: "סגירה", exact: true })
                .click();

            fixture.delivery("unavailable");
            await page.reload();
            await waitForHydration(page);
            await trigger.click();
            await expect(delivery).toContainText("לא כל הקבצים אומתו ב-Drive");
            await delivery.scrollIntoViewIfNeeded();
            await expectReadableWarning(
                delivery,
                he.integrations.google_sheets.file_links_unavailable_title,
                he.integrations.google_sheets.file_links_unavailable_help,
            );
            await attachScreenshot("sheets-unverified-drive-result", page);
            expect(
                await page.evaluate(() => document.documentElement.scrollWidth),
            ).toBeLessThanOrEqual(width + 1);
        });
    });
}

for (const width of [1280, 390]) {
    test.describe(`Move input profile ${width}px`, () => {
        test.use({
            viewport: { width, height: 900 },
            isMobile: width === 390,
            hasTouch: width === 390,
        });
        test(`moving a field through the menu preserves settings, focus and history at ${width}px`, async ({
            page,
            createForm,
        }) => {
            const source = {
                id: "movable",
                name: "בחירה להעברה",
                type: "select",
                required: true,
                allow_creation: true,
                select: {
                    options: [{ name: "אפשרות א" }, { name: "אפשרות ב" }],
                },
            };
            const form = await createForm([source, allocationField()]);
            await loginOwner(page);
            await openEditor(page, form.slug);
            const sourceRow = page.locator(
                '[role="listitem"][data-field-id="movable"]',
            );
            await sourceRow.locator("[data-repeater-move-menu]").click();
            const destination = page.locator(
                '[data-repeater-move-to="allocations"]',
            );
            await expect(destination).toBeEnabled();
            await attachScreenshot("move-destination-menu", page);
            const { saved, result: movedChild } = await saveFieldMove(
                page,
                form,
                "item",
                async () => {
                    await destination.click();
                    return expectMovedChildFocus(page);
                },
            );
            let child = movedChild;
            const savedForm = (await saved.json()).form;
            expect(
                savedForm.properties.some((field) => field.id === "movable"),
            ).toBe(false);
            expect(
                savedForm.properties
                    .find((field) => field.id === "allocations")
                    .repeater.fields.find((field) => field.id === "movable"),
            ).toMatchObject(source);
            await expect(
                child
                    .locator('[data-setting="allow_creation"]')
                    .getByRole("switch"),
            ).toBeChecked();
            await expect(
                child.getByRole("checkbox", { name: "שדה חובה", exact: true }),
            ).toBeChecked();
            await attachScreenshot("moved-child-settings", page);

            await saveFieldMove(page, form, "form", () =>
                historyAction(page, "ביטול פעולה"),
            );
            await expect(sourceRow).toBeVisible();

            await saveFieldMove(page, form, "item", async () => {
                await historyAction(page, "ביצוע מחדש");
                child = await expectMovedChildFocus(page);
            });
            await expect(sourceRow).toHaveCount(0);
            child = await openChildSettings(page, form.slug, "movable");
            await expect(
                child
                    .locator('[data-setting="allow_creation"]')
                    .getByRole("switch"),
            ).toBeChecked();
            await expect(
                child.getByRole("checkbox", { name: "שדה חובה", exact: true }),
            ).toBeChecked();
            expect(
                await page.evaluate(() => document.documentElement.scrollWidth),
            ).toBeLessThanOrEqual(width + 1);
        });
    });
}

test("moving a calculated field preserves its formula and one-step saved history", async ({
    page,
    createForm,
}) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const calculation = {
        id: "movable",
        name: "שנת החשבונית",
        type: "computed",
        mode: "date_part",
        date_field: "invoice_date",
        date_part: "year",
        formula: "YEAR({invoice_date})",
    };
    const form = await createForm([
        { id: "invoice_date", name: "תאריך החשבונית", type: "date" },
        calculation,
        allocationField(),
    ]);
    await loginOwner(page);
    await openEditor(page, form.slug);
    const source = page.locator('[role="listitem"][data-field-id="movable"]');
    await source.locator("[data-repeater-move-menu]").click();
    await saveFieldMove(page, form, "item", async () => {
        await page.locator('[data-repeater-move-to="allocations"]').click();
        await expectMovedChildFocus(page);
    });
    await saveFieldMove(page, form, "form", () =>
        historyAction(page, "ביטול פעולה"),
    );
    await expect(source).toBeVisible();
    const { saved } = await saveFieldMove(page, form, "item", async () => {
        await historyAction(page, "ביצוע מחדש");
        await expectMovedChildFocus(page);
    });
    const persisted = (await saved.json()).form.properties
        .find((field) => field.id === "allocations")
        .repeater.fields.find((field) => field.id === "movable");
    expect(persisted).toMatchObject(calculation);
    const child = await openChildSettings(page, form.slug, "movable");
    await expect(child.locator("#movable-computed-mode")).toContainText(
        "חודש, שנה או יום",
    );
});

test("a dependent calculation blocks the move with a named explanation", async ({
    page,
    createForm,
}) => {
    const form = await createForm([
        { id: "movable", name: "סכום להעברה", type: "number" },
        {
            id: "dependent",
            name: "סכום כפול לדוח",
            type: "computed",
            formula: "{movable} * 2",
        },
        allocationField(),
    ]);
    await loginOwner(page);
    await openEditor(page, form.slug);
    const sourceRow = page.locator(
        '[role="listitem"][data-field-id="movable"]',
    );
    await sourceRow.locator("[data-repeater-move-menu]").click();
    await expect(
        page.locator('[data-repeater-move-to="allocations"]'),
    ).toBeDisabled();
    await expect(
        page.getByText(
            he.editor.field_options.repeater.move_blocked_formula.replace(
                "{name}",
                "סכום כפול לדוח",
            ),
            { exact: true },
        ),
    ).toBeVisible();
    await expect(
        page.getByRole("button", {
            name: "פתיחת ההגדרות של ״סכום כפול לדוח״",
            exact: true,
        }),
    ).toBeVisible();
    await attachScreenshot("blocked-field-move", page);
    await page.keyboard.press("Escape");
    await expect(sourceRow).toBeVisible();
    await openEditor(page, form.slug);
    await expect(sourceRow).toBeVisible();
});

for (const surface of ["list", "preview"]) {
    test(`a real drag from the ${surface} moves into the list rather than beside it`, async ({
        page,
        createForm,
    }) => {
        await page.setViewportSize({ width: 1440, height: 1100 });
        const form = await createForm([
            {
                id: "movable",
                name: "הערה להעברה",
                type: "text",
                placeholder: "הקלידו הערה",
                required: false,
            },
            allocationField({ min_entries: 1 }),
        ]);
        await loginOwner(page);
        await openEditor(page, form.slug);
        const root =
            surface === "list"
                ? page.locator('[data-tour="fields-list"]')
                : page.locator(".form-editor-preview");
        const source = root.locator('[data-field-id="movable"]');
        await source.scrollIntoViewIfNeeded();
        const handle =
            surface === "list"
                ? source.locator(".field-drag-handle")
                : source.locator(".handle");
        await source.hover();
        const start = await handle.boundingBox();
        if (!start) throw new Error(`Missing ${surface} drag handle`);
        await page.mouse.move(
            start.x + start.width / 2,
            start.y + start.height / 2,
        );
        await page.mouse.down();
        await page.mouse.move(
            start.x + start.width / 2 + 12,
            start.y + start.height / 2 + 12,
            { steps: 5 },
        );
        const target = root.locator(
            '[data-repeater-drop-target="allocations"]',
        );
        await expect(target).toBeVisible();
        await expect(target).toContainText("בתוך הרשימה, לא לפניה או אחריה.");
        await target.scrollIntoViewIfNeeded();
        const end = await target.boundingBox();
        if (!end) throw new Error(`Missing ${surface} nested drop target`);
        await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, {
            steps: 15,
        });
        await target.hover();
        const drop = await target.boundingBox();
        if (!drop)
            throw new Error(
                `The ${surface} target disappeared during the drag`,
            );
        const point = {
            x: drop.x + drop.width / 2,
            y: drop.y + drop.height / 2,
        };
        await page.mouse.move(point.x, point.y);
        expect(
            await target.evaluate(
                (element, point) =>
                    element.contains(
                        document.elementFromPoint(point.x, point.y),
                    ),
                point,
            ),
        ).toBe(true);
        const { saved } = await saveFieldMove(page, form, "item", async () => {
            await page.mouse.up();
            await expectMovedChildFocus(page);
        });
        const fields = (await saved.json()).form.properties;
        expect(fields.map((field) => field.id)).toEqual(["allocations"]);
        expect(
            fields[0].repeater.fields.filter((field) => field.id === "movable"),
        ).toHaveLength(1);
        const child = await openChildSettings(page, form.slug, "movable");
        await expect(child).toBeVisible();
    });
}
