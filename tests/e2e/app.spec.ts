import { test, expect, type Browser, type BrowserContext, type Page, type Locator } from '@playwright/test';

/** The "Searchable text" tab is off by default, even for the Super Admin: switch it on (Settings → UI settings) through the API. */
async function enableSearchableText(page: Page) {
  const me = await (await page.request.get('/api/auth/me')).json();
  await page.request.patch('/api/me/settings', { data: { ui_settings: { ...me.settings.ui_settings, show_searchable_text: true } }, headers: { 'X-CSRF-Token': me.csrfToken } });
}

test.describe.configure({ mode: 'serial' });

const ADMIN = { email: 'root@e2e.test', initial: 'Initial-Pass-9876!', pw: 'Changed-Pass-4321!' };
const ALICE = { email: 'alice@e2e.test', pw: 'Strong-Secret-Pass-123!' };
const BOB = { email: 'bob@e2e.test', pw: 'Another-Secure-Pass-4567!' };

let adminCtx: BrowserContext;
let aliceCtx: BrowserContext;
let bobCtx: BrowserContext;
let admin: Page;
let alice: Page;
let bob: Page;
let paramUrl = '';
let paramId = 0;
let descText = '';

/** Confirms the app's own confirmation modal (replaces native window.confirm). */
async function confirmModal(page: Page) {
  const dlg = page.getByRole('dialog', { name: 'Please confirm' });
  await expect(dlg).toBeVisible();
  await dlg.getByRole('button', { name: 'Confirm' }).click();
  await expect(dlg).toBeHidden();
}

async function register(browser: Browser, u: { email: string; pw: string }) {
  const ctx = await browser.newContext({ baseURL: 'http://127.0.0.1:3077', viewport: { width: 1600, height: 900 } });
  const p = await ctx.newPage();
  await p.goto('/register');
  await p.locator('#r-name').fill(u.email.split('@')[0]);
  await p.locator('#r-email').fill(u.email);
  await p.locator('#r-pw').fill(u.pw);
  await p.locator('#r-pw2').fill(u.pw);
  await p.getByRole('button', { name: 'Create account' }).click();
  await expect(p.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  return { ctx, p };
}

async function selectText(host: Locator, text: string) {
  await host.evaluate((el, t) => {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n: Node | null;
    while ((n = w.nextNode())) {
      const i = (n.textContent ?? '').indexOf(t);
      if (i >= 0) {
        const r = document.createRange();
        r.setStart(n, i);
        r.setEnd(n, i + t.length);
        const s = window.getSelection()!;
        s.removeAllRanges();
        s.addRange(r);
        // the menu opens on a right-click on the selected text
        const b = r.getBoundingClientRect();
        el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: b.left + b.width / 2, clientY: b.top + b.height / 2 }));
        return;
      }
    }
    throw new Error('text not found: ' + t);
  }, text);
}

test.beforeAll(async ({ browser }) => {
  adminCtx = await browser.newContext({ baseURL: 'http://127.0.0.1:3077', viewport: { width: 1600, height: 900 } });
  admin = await adminCtx.newPage();
});
test.afterAll(async () => {
  await adminCtx?.close();
  await aliceCtx?.close();
  await bobCtx?.close();
});

test.describe('authentication', () => {
  test('anonymous visitors are sent to the sign-in page', async ({ page }) => {
    await page.goto('/parameters');
    await expect(page).toHaveURL(/\/login$/);
    expect((await page.request.get('/api/dashboard')).status()).toBe(401);
  });

  test('wrong password shows a uniform error', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email address').fill(ADMIN.email);
    await page.getByLabel('Password').fill('nope-nope-nope');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert')).toContainText('Invalid email or password');
  });

  test('Super Admin must change the bootstrap password before using the app', async () => {
    await admin.goto('/login');
    await admin.getByLabel('Email address').fill(ADMIN.email);
    await admin.getByLabel('Password').fill(ADMIN.initial);
    await admin.getByRole('button', { name: 'Sign in' }).click();
    await expect(admin.getByRole('heading', { name: 'Change password' })).toBeVisible();
    await admin.locator('#cp1').fill(ADMIN.initial);
    await admin.locator('#cp2').fill(ADMIN.pw);
    await admin.locator('#cp3').fill(ADMIN.pw);
    await admin.getByRole('button', { name: 'Change password' }).click();
    await expect(admin.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  });

  test('registration form: password mismatch blocked; success logs in immediately as Normal User', async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: 'http://127.0.0.1:3077' });
    const p = await ctx.newPage();
    await p.goto('/register');
    await p.locator('#r-email').fill('mismatch@e2e.test');
    await p.locator('#r-pw').fill('Valid-Password-123!');
    await p.locator('#r-pw2').fill('Different-123!');
    await expect(p.getByText('Passwords do not match.')).toBeVisible();
    await expect(p.getByRole('button', { name: 'Create account' })).toBeDisabled();
    await ctx.close();

    const a = await register(browser, ALICE);
    aliceCtx = a.ctx; alice = a.p;
    const b = await register(browser, BOB);
    bobCtx = b.ctx; bob = b.p;
    const me = await alice.request.get('/api/auth/me');
    expect((await me.json()).user.role).toBe('user');
    await expect(alice.getByText('Administration')).toHaveCount(0); // no admin menu for normal users
    expect((await alice.request.get('/api/admin/users')).status()).toBe(403);
  });

  test('session survives a full page reload (cookie + server-side session)', async () => {
    await alice.reload();
    await expect(alice.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  });
});

test.describe('dashboard & knowledge base', () => {
  test('dashboard counts come from the database', async () => {
    const api = await (await admin.request.get('/api/dashboard')).json();
    await admin.goto('/');
    await expect(admin.locator('.stat', { hasText: 'Parameters' }).first().locator('b')).toHaveText(String(api.totals.parameters));
    expect(api.totals.parameters).toBeGreaterThan(20);
    expect(api.totals.modbusRegisters).toBeGreaterThan(5);
    expect(api.totals.documents).toBe(2);
  });

  test('parameter list: search filters, unverified/verified badges, unmapped shown honestly', async () => {
    await admin.goto('/parameters');
    await expect(admin.locator('tbody tr').first()).toBeVisible();
    const before = await admin.locator('tbody tr').count();
    await admin.getByLabel('Search parameters').fill('acceleration');
    await expect(async () => expect(await admin.locator('tbody tr').count()).toBeLessThan(before)).toPass();
    await expect(admin.locator('tbody')).toContainText(/accel/i);
    await admin.getByLabel('Search parameters').fill('zzzz-no-such-parameter');
    await expect(admin.getByText('No parameters match')).toBeVisible();
  });

  test('opening a parameter gives a stable research URL; tabs, back/forward, refresh restore the exact state', async () => {
    const list = await (await admin.request.get('/api/parameters?limit=200')).json();
    let chosen: any = null;
    for (const p of list.rows) {
      const d = await (await admin.request.get(`/api/parameters/${p.id}`)).json();
      if (d.description_en && d.description_en.length > 40 && d.evidence?.length) { chosen = d; break; }
    }
    expect(chosen, 'a parameter with description + evidence exists').toBeTruthy();
    paramId = chosen.id;
    descText = chosen.description_en;
    await admin.goto(`/parameter/${paramId}`);
    await expect(admin).toHaveURL(new RegExp(`/research/parameters/[^/]+/[^/]+/${paramId}$`));
    paramUrl = new URL(admin.url()).pathname;
    await expect(admin.getByRole('heading', { level: 1 })).toContainText(chosen.code);
    await expect(admin.locator('nav.crumbs')).toContainText(`Parameter ${chosen.code}`);

    await admin.getByRole('tab', { name: 'Explanation' }).click();
    await expect(admin).toHaveURL(new RegExp('/explanation$'));
    await admin.getByRole('tab', { name: 'Manual page' }).click();
    await expect(admin).toHaveURL(new RegExp('/original$'));
    await admin.goBack();
    await expect(admin).toHaveURL(new RegExp('/explanation$'));
    await admin.goBack();
    await expect(admin).toHaveURL(new RegExp(`${paramId}$`));
    await expect(admin.getByText(/PDF page index/)).toBeVisible(); // the source is part of the Details tab
    await admin.goForward();
    await admin.reload();
    await expect(admin).toHaveURL(new RegExp('/explanation$'));
    await expect(admin.getByRole('tab', { name: 'Explanation' })).toHaveAttribute('aria-selected', 'true');
    // earlier addresses still open the tab that holds that content
    await admin.goto(`${paramUrl}/detailed`);
    await expect(admin.getByRole('tab', { name: 'Explanation' })).toHaveAttribute('aria-selected', 'true');
    await admin.goto(`${paramUrl}/source`);
    await expect(admin.getByRole('tab', { name: 'Details' })).toHaveAttribute('aria-selected', 'true');
    // breadcrumb click navigates to the earlier location
    await admin.locator('nav.crumbs a').first().click();
    await expect(admin).toHaveURL(/\/$/);
  });

  test('original documentation tab shows the real manual page image with source reference', async () => {
    // the Searchable text tab is off by default for the Super Admin (Settings → UI settings); switch it on for the checks below
    const me0 = await (await admin.request.get('/api/auth/me')).json();
    expect(me0.settings.ui_settings.show_searchable_text).toBe(false);
    await admin.request.patch('/api/me/settings', { data: { ui_settings: { ...me0.settings.ui_settings, show_searchable_text: true } }, headers: { 'X-CSRF-Token': me0.csrfToken } });
    await admin.goto(`${paramUrl}/original`);
    const img = admin.locator('.page-img-wrap img');
    await expect(img).toBeVisible({ timeout: 45_000 });
    await expect.poll(async () => img.evaluate((i: HTMLImageElement) => i.naturalWidth), { timeout: 45_000 }).toBeGreaterThan(200);
    // the source card and the page title / evidence-quote block are not shown on this tab; the page controls are
    await expect(admin.getByText(/PDF page \d+\//)).toHaveCount(0);
    await expect(admin.getByText('Evidence quote:')).toHaveCount(0);
    await expect(admin.getByRole('button', { name: 'Searchable text' })).toBeVisible();
    await expect(admin.getByRole('link', { name: 'Open original PDF' }).first()).toBeVisible();
  });

  test('missing record shows a message and does not redirect to another record', async () => {
    await admin.goto('/research/parameters/x/y/999999');
    await expect(admin.getByRole('alert')).toContainText(/not found/i);
    await expect(admin).toHaveURL(/999999$/);
  });

  test('Modbus register explorer finds a register by its stored decimal/hex conversion; detail keeps original address', async () => {
    const regs = await (await admin.request.get('/api/registers?limit=500')).json();
    const withConv = regs.rows.find((r: any) => r.conversions.length);
    expect(withConv, 'a register with a math conversion exists').toBeTruthy();
    const conv = withConv.conversions[0].value as string;
    await admin.goto('/modbus/registers');
    await admin.getByLabel('Search registers').fill(conv);
    await expect(admin.locator('tbody')).toContainText(withConv.original_address);
    await admin.getByRole('link', { name: withConv.original_address }).first().click();
    await expect(admin).toHaveURL(/\/research\/modbus\/.+\/registers\/\d+$/);
    await expect(admin.getByRole('heading', { level: 1 })).toContainText(withConv.original_address);
    await expect(admin.getByRole('tab', { name: 'Details' })).toHaveAttribute('aria-selected', 'true'); // scaling & addressing is part of Details
    await expect(admin.getByText('Mathematical address conversions')).toBeVisible();
    await expect(admin.getByText(/mathematical|base-16|base-10/i).first()).toBeVisible();
  });

  test('address converter performs base conversion only', async () => {
    await admin.goto('/modbus/converter');
    await admin.locator('#hx').fill('2103H');
    await expect(admin.locator('td', { hasText: /^0x2103 = 8451$/ })).toBeVisible();
    await admin.locator('#dc').fill('8451');
    await expect(admin.locator('td', { hasText: '0x2103' }).first()).toBeVisible();
    await admin.locator('#hx').fill('zz!');
    await expect(admin.getByText(/Enter a hexadecimal/)).toBeVisible();
  });

  test('comparison: two brands side by side, gaps are "Not Documented", exports work', async () => {
    // export buttons are an optional UI setting (hidden by default): switch them on for this user
    const csrf = (await (await admin.request.get('/api/auth/me')).json()).csrfToken;
    await admin.request.patch('/api/me/settings', { data: { ui_settings: { show_export_csv: true, show_export_json: true } }, headers: { 'X-CSRF-Token': csrf } });
    await admin.goto('/compare');
    const boxes = admin.locator('input[type=checkbox]');
    await boxes.nth(0).click();
    await expect(boxes.nth(0)).toBeChecked();
    await boxes.nth(1).click();
    await expect(boxes.nth(1)).toBeChecked();
    await expect(admin.locator('table.cmp thead th.model')).toHaveCount(2);
    await expect(admin.locator('table.cmp tbody tr').first()).toBeVisible();
    await expect(admin.locator('table.cmp')).toContainText('Not Documented');
    const [dl] = await Promise.all([admin.waitForEvent('download'), admin.getByRole('button', { name: 'Export CSV' }).click()]);
    expect(dl.suggestedFilename()).toMatch(/\.csv$/);
  });

  test('global search finds parameters and manual page text', async () => {
    await admin.goto('/');
    await admin.getByLabel('Global search').fill('frequency');
    await expect(admin.locator('.popover').getByRole('heading', { name: /Manual text/ })).toBeVisible();
    await expect(admin.locator('.popover')).toContainText(/Parameters|Common functions/);
  });
});

test.describe('layout: full width, split view', () => {
  test('research workspace uses the full width on a 2560px display (no max-width)', async () => {
    await admin.setViewportSize({ width: 2560, height: 1300 });
    await admin.goto(paramUrl);
    await expect(admin.getByRole('heading', { level: 1 })).toBeVisible();
    await expect.poll(async () => admin.locator('.page').first().evaluate((e) => e.getBoundingClientRect().width)).toBeGreaterThan(2560 - 252 - 20);
    const mw = await admin.locator('.page').first().evaluate((e) => getComputedStyle(e).maxWidth);
    expect(mw).toBe('none');
    await admin.setViewportSize({ width: 1600, height: 900 });
  });

  test('split view: toggle, drag-resize, persists per user across reload', async () => {
    await admin.goto(`${paramUrl}`);
    const toggle = admin.getByRole('button', { name: /Split/ });
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await admin.keyboard.press('Control+.');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await admin.keyboard.press('Control+.');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    const div = admin.locator('.split .divider');
    await expect(div).toBeVisible();
    const panes = admin.locator('.split > .pane');
    await expect(panes).toHaveCount(2);
    const total = await admin.locator('.split').evaluate((e) => e.getBoundingClientRect().width);
    const box = (await div.boundingBox())!;
    await admin.mouse.move(box.x + 4, box.y + 40);
    await admin.mouse.down();
    await admin.mouse.move(box.x - 300, box.y + 40, { steps: 8 });
    await admin.mouse.up();
    await expect.poll(async () => (await panes.first().boundingBox())!.width / total).toBeLessThan(0.45);
    const ratioBefore = (await panes.first().boundingBox())!.width / total;
    await admin.waitForTimeout(600);
    await admin.reload();
    await expect(admin.getByRole('button', { name: /Split/ })).toHaveAttribute('aria-pressed', 'true');
    const total2 = await admin.locator('.split').evaluate((e) => e.getBoundingClientRect().width);
    const ratioAfter = (await admin.locator('.split > .pane').first().boundingBox())!.width / total2;
    expect(Math.abs(ratioAfter - ratioBefore)).toBeLessThan(0.04);
    // right pane shows the original manual page next to the explanation
    await expect(admin.locator('.split > .pane').nth(1).locator('.page-img-wrap img, .evidence-quote').first()).toBeVisible({ timeout: 45_000 });
    // another user's layout is independent
    await alice.goto(paramUrl);
    await expect(alice.getByRole('button', { name: /Split/ })).toHaveAttribute('aria-pressed', 'false');
    await admin.getByRole('button', { name: /Split/ }).click();
    await expect(admin.locator('.split')).toHaveCount(0);
  });
});

test.describe('curation by Super Admin', () => {
  test('Metadata and explanation are saved, cited, and shown to normal users; manufacturer values stay untouched', async () => {
    const before = await (await admin.request.get(`/api/parameters/${paramId}`)).json();
    await admin.goto(paramUrl);
    await admin.getByText('Edit metadata (Super Admin)').click();
    await admin.getByRole('button', { name: 'Save metadata' }).click();
    await expect(admin.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
    await admin.getByLabel('Explanation text').fill('E2E documented explanation text.');
    await admin.getByRole('button', { name: 'Add explanation' }).click();
    await expect(admin.getByRole('status').filter({ hasText: 'Explanation added' })).toBeVisible();
    // normal user sees it
    await alice.goto(paramUrl);
    await alice.getByRole('tab', { name: 'Explanation' }).click();
    await expect(alice.getByText('E2E documented explanation text.')).toBeVisible();
    // technical values unchanged
    const after = await (await admin.request.get(`/api/parameters/${paramId}`)).json();
    for (const k of ['code', 'name', 'unit', 'default_value', 'min_value', 'max_value', 'description_en']) expect(after[k]).toBe(before[k]);
    expect(after.explanations[0].evidence_status).toBe('Explicitly Documented'); // cited
    // normal users cannot call the editor APIs
    const csrf = (await (await alice.request.get('/api/auth/me')).json()).csrfToken;
    expect((await alice.request.patch(`/api/parameters/${paramId}`, { data: { description_bn: 'x' }, headers: { 'X-CSRF-Token': csrf } })).status()).toBe(403);
    await expect(alice.getByText('Edit metadata (Super Admin)')).toHaveCount(0);
  });

  test('model tabs on a record page open the equivalent record of that model', async () => {
    const list = await (await admin.request.get('/api/parameters?limit=300')).json();
    let target: any = null;
    for (const p of list.rows) {
      const d = await (await admin.request.get(`/api/parameters/${p.id}`)).json();
      if (d.otherBrandImplementations.length) { target = d; break; }
    }
    expect(target).toBeTruthy();
    const other = target.otherBrandImplementations[0];
    await admin.goto(`/parameter/${target.id}`);
    await expect(admin.getByRole('heading', { level: 1 })).toContainText(target.code);
    const tabs = admin.locator('.model-tabs');
    await expect(tabs).toBeVisible(); // tabs are shown on research pages too
    await expect(tabs.locator('button.current')).toHaveCount(1);
    await tabs.locator('button', { hasText: other.model.replace(/\s*\(.*$/, '') }).click();
    await expect(admin).toHaveURL(new RegExp(`/research/parameters/.+/${other.id}$`));
    await expect(admin.getByRole('heading', { level: 1 })).toContainText(other.code);
    await admin.locator('.model-tabs button').first().click(); // back to "All"
  });

  test('split view on list pages: clicking a record opens it in the right pane instead of navigating', async () => {
    await admin.goto('/parameters');
    const toggle = admin.getByRole('button', { name: /Split/ });
    if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click();
    const link = admin.locator('tbody td.code a').first();
    const code = (await link.textContent())!;
    await link.click();
    await expect(admin).toHaveURL(/\/parameters$/);
    const right = admin.locator('.split > .pane').nth(1);
    await expect(right).toContainText(code);
    await expect(right.locator('.page-img-wrap img, .evidence-quote').first()).toBeVisible({ timeout: 45_000 });
    await toggle.click(); // split off: links navigate again
    await expect(admin.locator('.split')).toHaveCount(0);
    await admin.locator('tbody td.code a').first().click();
    await expect(admin).toHaveURL(/\/research\/parameters\//);
  });

  test('split view can show another implementation next to this record', async () => {
    const list = await (await admin.request.get('/api/parameters?limit=300')).json();
    let target: any = null;
    for (const p of list.rows) {
      const d = await (await admin.request.get(`/api/parameters/${p.id}`)).json();
      if (d.otherBrandImplementations.length) { target = d; break; }
    }
    expect(target, 'a parameter that has an implementation in another brand exists').toBeTruthy();
    await admin.goto(`/parameter/${target.id}`);
    await expect(admin.getByRole('heading', { level: 1 })).toContainText(target.code);
    const toggle = admin.getByRole('button', { name: /Split/ });
    if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click();
    const other = target.otherBrandImplementations[0];
    await admin.getByLabel('Right pane content').selectOption({ value: String(other.id) });
    await expect(admin.locator('.split > .pane').nth(1)).toContainText(other.code);
    await expect(admin.locator('.split > .pane').nth(1)).toContainText(other.brand);
    await toggle.click();
    await expect(admin.locator('.split')).toHaveCount(0);
  });
});

test.describe('annotations: comments, highlights, public/private, display settings', () => {
  test('alice adds a comment+highlight on selected text; it persists after reload', async () => {
    await alice.goto(`${paramUrl}/detailed`);
    const host = alice.locator(`[data-content-key="param:${paramId}:desc"]`);
    await expect(host).toBeVisible();
    const phrase = descText.split(' ').slice(0, 3).join(' ');
    await selectText(host, phrase);
    await alice.getByRole('button', { name: 'Add Comment' }).click();
    await alice.locator('#ann-comment').fill('Alice private note about this');
    await alice.getByRole('button', { name: 'Save', exact: true }).last().click();
    const mark = host.locator('.annot').first();
    await expect(mark).toBeVisible();
    await expect(mark).toHaveClass(/c-green/);
    await expect(mark).toHaveText(phrase);
    await alice.reload();
    await expect(alice.locator(`[data-content-key="param:${paramId}:desc"] .annot`).first()).toHaveText(phrase);
    await alice.locator(`[data-content-key="param:${paramId}:desc"] .annot`).first().click();
    await expect(alice.getByRole('dialog', { name: /Annotations/ })).toContainText('Alice private note about this');
    await alice.keyboard.press('Escape');
  });

  test('private annotation is invisible to bob (UI and API)', async () => {
    await bob.goto(`${paramUrl}/detailed`);
    await expect(bob.locator(`[data-content-key="param:${paramId}:desc"]`)).toBeVisible();
    await expect(bob.locator('.annot')).toHaveCount(0);
    const api = await (await bob.request.get(`/api/annotations/for-content?keys=param:${paramId}:desc`)).json();
    expect(api).toEqual([]);
  });

  test('making it public shows it to bob read-only; going private hides it immediately', async () => {
    await alice.goto('/annotations');
    await alice.getByRole('button', { name: 'Make public' }).first().click();
    await bob.reload();
    const mark = bob.locator(`[data-content-key="param:${paramId}:desc"] .annot`).first();
    await expect(mark).toBeVisible();
    await mark.click();
    const dlg = bob.getByRole('dialog', { name: /Annotations/ });
    await expect(dlg).toContainText('Alice private note about this');
    await expect(dlg.getByRole('button', { name: 'Edit' })).toHaveCount(0); // read-only for others
    await bob.keyboard.press('Escape');
    // bob's display setting hides other users' public content, only for bob
    await bob.getByTitle(/Annotations: shown/).click();
    await bob.getByLabel(/Other users' public content/).uncheck();
    await expect(bob.locator('.annot')).toHaveCount(0);
    await bob.keyboard.press('Escape');
    await bob.reload(); // persists
    await expect(bob.locator('.annot')).toHaveCount(0);
    await alice.goto(`${paramUrl}/detailed`);
    await expect(alice.locator('.annot').first()).toBeVisible(); // alice unaffected
    // restore bob's preference and then alice goes private again
    await bob.getByTitle(/Annotations:/).click();
    await bob.getByLabel(/Other users' public content/).check();
    await expect(bob.locator('.annot').first()).toBeVisible();
    await alice.goto('/annotations');
    await alice.getByRole('button', { name: 'Make private' }).first().click();
    await bob.reload();
    await expect(bob.locator('.annot')).toHaveCount(0);
  });

  test('alice can move an annotation to Trash, restore it, and permanently delete it', async () => {
    await alice.goto('/annotations');
    await alice.getByRole('button', { name: 'Delete', exact: true }).first().click();
    await confirmModal(alice);
    await expect(alice.getByText('No annotations.')).toBeVisible();
    await alice.getByRole('button', { name: 'Trash' }).click();
    await expect(alice.getByRole('button', { name: 'Restore' })).toBeVisible();
    await alice.getByRole('button', { name: 'Restore' }).click();
    await expect(alice.getByText('Trash is empty.')).toBeVisible();
    await alice.getByRole('button', { name: 'My annotations' }).click();
    await expect(alice.locator('.card').first()).toContainText('Alice private note');
    await alice.getByRole('button', { name: 'Delete', exact: true }).first().click();
    await confirmModal(alice);
    await alice.getByRole('button', { name: 'Trash' }).click();
    await alice.getByRole('button', { name: 'Permanently delete' }).click();
    await confirmModal(alice);
    await expect(alice.getByText('Trash is empty.')).toBeVisible();
  });
});

test.describe('bookmarks', () => {
  test('save an exact research location into a new folder, reopen it, survives reload', async () => {
    await alice.goto(`${paramUrl}/advanced`);
    await alice.getByTitle('Save Research Bookmark').click();
    await alice.getByPlaceholder('New subfolder name here…').fill('Delta');
    await alice.getByRole('button', { name: 'Create folder' }).click();
    await alice.getByPlaceholder('New subfolder name here…').fill('Parameters');
    await alice.getByRole('button', { name: 'Create folder' }).click();
    await alice.locator('#bm-name').fill('My custom bookmark name');
    await alice.getByRole('dialog', { name: 'Save Research Bookmark' }).getByRole('button', { name: 'Save', exact: true }).click();
    await expect(alice.getByRole('dialog', { name: 'Save Research Bookmark' })).toBeHidden(); // the modal closes after a successful save
    await alice.goto('/bookmarks');
    await expect(alice.locator('.tree')).toContainText('Delta');
    const collapsed = alice.locator('.tree .tw', { hasText: '▸' }).first();
    if (await collapsed.count()) await collapsed.click(); // may already be expanded
    await expect(alice.locator('.tree')).toContainText('Parameters');
    await alice.getByRole('link', { name: 'My custom bookmark name' }).click();
    await expect(alice).toHaveURL(new RegExp('/advanced$'));
    await alice.reload();
    await expect(alice).toHaveURL(new RegExp('/advanced$'));
  });

  test('bookmarks are private; folders cannot be moved into their own descendants; non-empty delete keeps contents', async () => {
    await bob.goto('/bookmarks');
    await expect(bob.getByText('No bookmarks here.')).toBeVisible();
    const folders = await (await alice.request.get('/api/bookmarks/folders')).json();
    const parent = folders.find((f: any) => f.name === 'Delta');
    const child = folders.find((f: any) => f.name === 'Parameters');
    const csrf = (await (await alice.request.get('/api/auth/me')).json()).csrfToken;
    const bad = await alice.request.patch(`/api/bookmarks/folders/${parent.id}`, { data: { parent_id: child.id }, headers: { 'X-CSRF-Token': csrf } });
    expect(bad.status()).toBe(400);
    const del = await alice.request.delete(`/api/bookmarks/folders/${child.id}`, { headers: { 'X-CSRF-Token': csrf } });
    expect(del.status()).toBe(409);
    const ok = await alice.request.delete(`/api/bookmarks/folders/${child.id}?moveTo=parent`, { headers: { 'X-CSRF-Token': csrf } });
    expect(ok.status()).toBe(200);
    expect((await (await alice.request.get('/api/bookmarks')).json()).length).toBe(1);
  });

  test('folder create/rename use the app modal (no native prompt); delete is an icon with a confirmation modal', async () => {
    await alice.goto('/bookmarks');
    await alice.getByRole('button', { name: /^\+ Folder$/ }).click();
    const dlg = alice.getByRole('dialog', { name: 'New folder' });
    await dlg.getByLabel('New folder name').fill('Temp folder');
    await dlg.getByRole('button', { name: 'Create' }).click();
    await expect(dlg).toBeHidden();
    await expect(alice.locator('.tree')).toContainText('Temp folder');
    await alice.locator('.tree').getByText('Temp folder').click();
    expect(await alice.getByRole('button', { name: 'Delete folder' }).textContent()).toBe(''); // icon only, no text label
    await alice.getByRole('button', { name: 'Delete folder' }).click();
    await confirmModal(alice);
    await expect(alice.locator('.tree')).not.toContainText('Temp folder');
  });
});

test.describe('library, import and verification (Super Admin)', () => {
  test('library lists both imported manuals; page viewer renders and text search works', async () => {
    await enableSearchableText(admin);
    await admin.goto('/library');
    await expect(admin.locator('tbody tr')).toHaveCount(2);
    await admin.locator('tbody a').first().click();
    await expect(admin.getByRole('heading', { name: 'Revisions' })).toBeVisible();
    await admin.getByPlaceholder('Search extracted text…').fill('frequency');
    await expect(admin.locator('.snippet mark').first()).toBeVisible();
    await admin.getByRole('link', { name: 'View pages' }).first().click();
    await expect(admin).toHaveURL(/\/library\/revision\/\d+\/page\/1$/);
    await expect(admin.locator('.page-img-wrap img')).toBeVisible({ timeout: 45_000 });
    await admin.getByRole('button', { name: 'Searchable text' }).click();
    await expect(admin.locator('pre.annot-host')).toBeVisible();
    // highlight text on the manual page text, then open it: must show the annotation panel, not a blank view
    const pre = admin.locator('pre.annot-host');
    const word = ((await pre.innerText()).match(/[A-Za-z]{6,}/) ?? ['frequency'])[0];
    await selectText(pre, word);
    await admin.getByRole('button', { name: 'Highlight', exact: true }).click();
    const urlBefore = admin.url();
    await pre.locator('.annot').first().click();
    await expect(admin.getByRole('dialog', { name: /Annotations/ })).toBeVisible();
    expect(admin.url()).toBe(urlBefore);
    await expect(admin.locator('.topbar')).toBeVisible();
    // owner can switch visibility from the opened panel
    const dlg = admin.getByRole('dialog', { name: /Annotations/ });
    await expect(dlg.locator('.badge.dashed').first()).toHaveText('private');
    await dlg.getByRole('switch', { name: 'Visibility' }).first().click();
    await pre.locator('.annot').first().click();
    await expect(admin.getByRole('dialog', { name: /Annotations/ }).locator('.badge.dashed').first()).toHaveText('public');
    await admin.keyboard.press('Escape');
    await admin.getByRole('button', { name: 'Next page →' }).click();
    await expect(admin).toHaveURL(/page\/2(\?tab=text)?$/);
  });

  test('verification center: staged records need review; quote check visible; review dialog shows the evidence', async () => {
    await admin.goto('/verification');
    await expect(admin.getByRole('tab', { name: /Staged records/ }).or(admin.getByRole('button', { name: /Staged records/ }))).toBeVisible();
    await expect(admin.locator('tbody tr').first()).toBeVisible();
    await expect(admin.locator('tbody')).toContainText(/Quote matches|Quote NOT found|No text layer|Not checked/);
    await admin.locator('tbody tr.clickable').first().click();
    const dlg = admin.getByRole('dialog', { name: 'Review staged record' });
    await expect(dlg).toContainText('Evidence quote');
    await expect(dlg.getByRole('button', { name: /^(Approve|Create as separate record)$/ })).toBeVisible();
    await expect(dlg.getByRole('button', { name: 'Reject', exact: true })).toBeVisible();
  });

  test('marking a live record Verified requires an explicit action and is recorded', async () => {
    await admin.goto('/verification');
    await admin.getByRole('button', { name: 'Verify live records' }).click();
    const firstMark = admin.getByRole('button', { name: 'Mark Verified' }).first();
    await expect(firstMark).toBeVisible();
    const n = await (await admin.request.get('/api/parameters?verification=Verified&limit=1')).json();
    await firstMark.click();
    await expect.poll(async () => (await (await admin.request.get('/api/parameters?verification=Verified&limit=1')).json()).total).toBe(n.total + 1);
  });
});

test.describe('administration', () => {
  test('hiding a model removes it from normal users without deleting it; show restores it', async () => {
    const models = await (await alice.request.get('/api/models')).json();
    const m = models[0];
    await admin.goto('/admin/content');
    await admin.getByRole('button', { name: 'Models' }).click();
    const row = admin.locator('tr', { hasText: m.name }).first();
    await row.getByLabel(new RegExp(`^Visible: `)).uncheck();
    await expect.poll(async () => ((await (await alice.request.get('/api/models')).json()) as any[]).some((x) => x.id === m.id)).toBe(false);
    await admin.reload();
    await admin.getByRole('button', { name: 'Models' }).click();
    await expect(admin.locator('tr', { hasText: m.name }).first().getByLabel(/^Visible: /)).not.toBeChecked(); // persisted in SQLite
    await admin.locator('tr', { hasText: m.name }).first().getByLabel(/^Visible: /).check();
    await expect.poll(async () => ((await (await alice.request.get('/api/models')).json()) as any[]).some((x) => x.id === m.id)).toBe(true);
  });

  test('users page: live presence, per-user stats, storage; Super Admin sees real counts', async () => {
    await admin.goto('/admin/users');
    await expect(admin.locator('.stat', { hasText: 'Registered users' }).locator('b')).toHaveText('3');
    await expect(admin.locator('.stat', { hasText: 'Unique users online' }).locator('b')).not.toHaveText('…');
    await expect(admin.locator('tr', { hasText: ALICE.email })).toContainText('Normal User');
    await expect(admin.locator('tr', { hasText: ALICE.email }).locator('.badge.solid', { hasText: /tab/ })).toBeVisible({ timeout: 20_000 });
    await admin.getByRole('link', { name: ALICE.email }).click();
    await admin.getByRole('dialog').getByRole('tab', { name: 'Storage & limits' }).click(); // the user detail is split into tabs
    await expect(admin.getByRole('dialog')).toContainText('Filesystem reconciliation');
    await expect(admin.getByRole('dialog').getByRole('tab', { name: 'Login history' })).toBeVisible();
    await admin.keyboard.press('Escape');
  });

  test('disabling an account signs that user out immediately and blocks login; re-enable allows a new login', async ({ browser }) => {
    await admin.goto('/admin/users');
    await bob.goto('/');
    await expect(bob.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await bob.waitForTimeout(2000); // let bob's real-time connection open before the admin disables the account
    await admin.locator('tr', { hasText: BOB.email }).getByRole('button', { name: 'Disable' }).click();
    await confirmModal(admin);
    await expect(bob.getByRole('heading', { name: 'Sign in' })).toBeVisible({ timeout: 20_000 });
    await expect(bob.getByText(/disabled|signed out/i).first()).toBeVisible();
    expect((await bob.request.get('/api/dashboard')).status()).toBe(401);
    await bob.getByLabel('Email address').fill(BOB.email);
    await bob.getByLabel('Password').fill(BOB.pw);
    await bob.getByRole('button', { name: 'Sign in' }).click();
    await expect(bob.getByRole('alert')).toContainText(/disabled/i);
    await admin.locator('tr', { hasText: BOB.email }).getByRole('button', { name: 'Enable' }).click();
    await confirmModal(admin);
    await bob.getByRole('button', { name: 'Sign in' }).click();
    await expect(bob.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    void browser;
  });

  test('super admin can turn registration off; the register page then says it is closed', async ({ browser }) => {
    await admin.goto('/admin/settings');
    await admin.getByLabel(/Allow new user registration/).uncheck();
    const ctx = await browser.newContext({ baseURL: 'http://127.0.0.1:3077' });
    const p = await ctx.newPage();
    await p.goto('/register');
    await expect(p.getByRole('heading', { name: 'Registration closed' })).toBeVisible();
    await ctx.close();
    await admin.getByLabel(/Allow new user registration/).check();
  });

  test('Google sign-in: off by default; the Super Admin turns it on with a client ID; a bad token is refused', async () => {
    const cfg0 = await (await alice.request.get('/api/auth/google-config')).json();
    expect(cfg0.enabled).toBe(false);
    expect((await alice.request.post('/api/auth/google', { data: { credential: 'x' } })).status()).toBe(403);
    const csrf = (await (await admin.request.get('/api/auth/me')).json()).csrfToken as string;
    const bad = await admin.request.patch('/api/admin/settings', { data: { google_client_id: 'not a client id!' }, headers: { 'X-CSRF-Token': csrf } });
    expect(bad.status()).toBe(400);
    await admin.request.patch('/api/admin/settings', { data: { google_client_id: 'e2e-client-123456.apps.googleusercontent.com', google_login_enabled: true }, headers: { 'X-CSRF-Token': csrf } });
    const cfg1 = await (await alice.request.get('/api/auth/google-config')).json();
    expect(cfg1).toEqual({ enabled: true, clientId: 'e2e-client-123456.apps.googleusercontent.com' });
    expect((await alice.request.post('/api/auth/google', { data: { credential: 'not-a-real-token' } })).status()).toBe(401);
    await admin.request.patch('/api/admin/settings', { data: { google_login_enabled: false, google_client_id: '' }, headers: { 'X-CSRF-Token': csrf } });
    expect((await (await alice.request.get('/api/auth/google-config')).json()).enabled).toBe(false);
  });

  test('users list shows Super Admins first; a user can be deleted (anonymised, signed out) but not yourself or the last active Super Admin', async () => {
    const csrf = (await (await admin.request.get('/api/auth/me')).json()).csrfToken as string;
    const H = { 'X-CSRF-Token': csrf };
    const users = async () => (await (await admin.request.get('/api/admin/users')).json()) as any[];
    const rows0 = await users();
    expect(rows0[0].role).toBe('super_admin');
    // a throw-away user
    const mk = await admin.request.post('/api/admin/users', { data: { email: 'gone@e2e.test', password: 'Gone-Pass-12345!', displayName: 'Gone User', role: 'user' }, headers: H });
    expect(mk.status()).toBe(201);
    const id = (await mk.json()).id;
    const me = rows0.find((u: any) => u.role === 'super_admin');
    expect((await admin.request.post(`/api/admin/users/${id}/delete`, { data: {}, headers: H })).status()).toBe(400); // needs the confirmation
    expect((await admin.request.post(`/api/admin/users/${me.id}/delete`, { data: { confirm: true }, headers: H })).status()).toBe(409); // not yourself
    expect((await admin.request.post(`/api/admin/users/${id}/delete`, { data: { confirm: true }, headers: H })).status()).toBe(200);
    expect((await users()).some((u: any) => u.id === id)).toBe(false);
    // the e-mail address is free again and the old login no longer works
    const login = await admin.request.post('/api/auth/login', { data: { email: 'gone@e2e.test', password: 'Gone-Pass-12345!' } });
    expect(login.status()).toBe(401);
    expect((await admin.request.post(`/api/admin/users/${id}/delete`, { data: { confirm: true }, headers: H })).status()).toBe(404);
  });

  test('e-mail notifications: SMTP status is reported, settings are validated, a test mail fails clearly when SMTP is not set', async () => {
    const csrf = (await (await admin.request.get('/api/auth/me')).json()).csrfToken as string;
    const H = { 'X-CSRF-Token': csrf };
    const st = await (await admin.request.get('/api/admin/mail')).json();
    expect(st.configured).toBe(false); // tests run without SMTP
    expect((await admin.request.patch('/api/admin/settings', { data: { notify_email: 'nope' }, headers: H })).status()).toBe(400);
    expect((await admin.request.patch('/api/admin/settings', { data: { notify_email: 'boss@e2e.test', notify_on_payment: false }, headers: H })).status()).toBe(200);
    const test = await admin.request.post('/api/admin/mail/test', { data: {}, headers: H });
    expect(test.status()).toBe(400);
    expect((await test.json()).error?.message ?? (await test.text())).toContain('SMTP');
    expect((await alice.request.get('/api/admin/mail')).status()).toBe(403);
    await admin.request.patch('/api/admin/settings', { data: { notify_email: '', notify_on_payment: true }, headers: H });
  });

  test('backups can be created and verified from the UI', async () => {
    await admin.goto('/admin/settings');
    await admin.getByRole('button', { name: 'Create verified backup now' }).click();
    await expect(admin.locator('tbody tr').first()).toContainText('✓');
  });

  test('activity log records admin actions without secrets', async () => {
    await admin.goto('/admin/logs');
    await expect(admin.locator('tbody')).toContainText('admin_disable_account');
    const text = await admin.locator('table').innerText();
    expect(text).not.toMatch(/Password-|vfdkb_sid|token_hash/);
  });
});

test.describe('premium: free limits, plans dialog, subscription review (Super Admin)', () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
  const baseCfg = {
    locked_menus: [] as string[], locked_models: [] as number[], lock_search: false, lock_custom_category: false, lock_requests: true,
    max_upload_mb: 2, max_comments: 20, max_highlights: 50, max_bookmarks: 20,
    plans: { monthly: { price: 99 }, yearly: { price: 450 } },
    payment: { bkash_number: '01700000000', bkash_type: 'Personal', banks: [{ bank: 'Test Bank', account_name: 'VFD KB', account_number: '123456', branch: 'Main' }], receipt_email: 'pay@example.test', instructions: 'Pay then attach the receipt.' },
  };
  const setCfg = async (over: object) => {
    const r = await admin.request.put('/api/premium-admin/config', { data: { ...baseCfg, ...over }, headers: { 'X-CSRF-Token': await csrfOf(admin) } });
    expect(r.status()).toBe(200);
  };
  const csrfOf = async (p: Page) => (await (await p.request.get('/api/auth/me')).json()).csrfToken as string;

  test('a new user has free full access for a few days; the Super Admin can end it, then the user is on the free plan', async () => {
    const st0 = await (await alice.request.get('/api/premium/status')).json();
    expect(st0.isPro).toBe(true);
    expect(st0.plan).toBe('trial');
    expect(new Date(st0.trialEndsAt).getTime()).toBeGreaterThan(Date.now() + 29 * 86400_000); // default: 30 days
    const list = await (await admin.request.get(`/api/admin/users?q=${encodeURIComponent(ALICE.email)}`)).json();
    const row = (list.rows ?? list).find((u: any) => u.email === ALICE.email);
    expect(row.full_access_until).toBeTruthy();
    const r = await admin.request.patch(`/api/admin/users/${row.id}`, { data: { fullAccessUntil: null }, headers: { 'X-CSRF-Token': await csrfOf(admin) } });
    expect(r.status()).toBe(200);
    const st1 = await (await alice.request.get('/api/premium/status')).json();
    expect(st1.isPro).toBe(false);
    expect(st1.plan).toBeNull();
  });

  test('normal users cannot read or change premium settings; the Superadmin Panel button is admin-only', async () => {
    expect((await alice.request.get('/api/premium-admin/config')).status()).toBe(403);
    expect((await alice.request.get('/api/premium-admin/subscriptions')).status()).toBe(403);
    await alice.goto('/');
    await expect(alice.getByRole('link', { name: 'Superadmin Panel' })).toHaveCount(0);
    await admin.goto('/');
    await admin.getByRole('link', { name: 'Superadmin Panel' }).click();
    await expect(admin).toHaveURL(/\/superadmin\/subscriptions$/);
    await expect(admin.getByRole('heading', { name: 'Subscriptions' })).toBeVisible();
    await expect(admin.getByRole('link', { name: 'Premium Settings' })).toBeVisible();
    await expect(admin.getByRole('link', { name: 'Back to app' })).toBeVisible();
    await admin.getByRole('link', { name: 'Premium Settings' }).click();
    await expect(admin.getByRole('heading', { name: 'Premium Settings' })).toBeVisible();
    await expect(admin.getByLabel('Max comments (count)')).toHaveValue('20');
    await expect(admin.getByLabel('bKash number')).toHaveValue('');
    await admin.getByRole('link', { name: 'Back to app' }).click();
    await expect(admin.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  });

  test('a locked menu opens the plans dialog; a limit of 0 answers 402 with the same dialog', async () => {
    await setCfg({ locked_menus: ['/compare'], lock_search: true, max_bookmarks: 0 });
    await alice.goto('/');
    await alice.reload();
    await alice.getByRole('link', { name: 'Multi-Brand Comparison' }).click();
    const dlg = alice.getByRole('dialog', { name: 'Get Pro' });
    await expect(dlg).toBeVisible();
    await expect(dlg).toContainText('৳99');
    await expect(dlg).toContainText('৳450');
    await expect(dlg).toContainText('01700000000');
    await expect(dlg).toContainText('pay@example.test');
    await alice.keyboard.press('Escape');
    await alice.goto('/compare'); // direct address: the page itself is replaced by a notice
    await expect(alice.getByRole('heading', { name: 'Pro feature' })).toBeVisible();
    // server-side limits answer 402
    const csrf = await csrfOf(alice);
    const bm = await alice.request.post('/api/bookmarks', { data: { name: 'x', research_url: '/parameters' }, headers: { 'X-CSRF-Token': csrf } });
    expect(bm.status()).toBe(402);
    expect((await bm.json()).code).toBe('PREMIUM_REQUIRED');
    expect((await alice.request.get('/api/search?q=abc')).status()).toBe(402);
    // search box opens the dialog instead of searching
    await alice.goto('/');
    await alice.getByRole('searchbox', { name: 'Global search' }).or(alice.getByLabel('Global search')).first().click();
    await expect(alice.getByRole('dialog', { name: 'Get Pro' })).toBeVisible();
    await alice.keyboard.press('Escape');
  });

  test('subscribe: profile first, then receipt; admin makes the user premium; limits stop applying; admin cancels', async () => {
    await alice.goto('/');
    await alice.getByRole('button', { name: /Get Pro/ }).click();
    const dlg = alice.getByRole('dialog', { name: 'Get Pro' });
    await dlg.getByRole('button', { name: 'Choose Monthly' }).click();
    // no phone number yet → profile step
    const prof = alice.getByRole('dialog', { name: 'Complete your profile' });
    await expect(prof).toBeVisible();
    await prof.getByLabel('Phone number').fill('+880 1711-123456');
    await prof.getByRole('button', { name: 'Save and continue' }).click();
    const pay = alice.getByRole('dialog', { name: 'Monthly plan' });
    await expect(pay).toContainText('৳99');
    await pay.getByRole('button', { name: /Submit Monthly request/ }).click();
    await expect(pay.getByRole('alert')).toContainText('receipt');
    await pay.getByLabel('Payment receipt').setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: png });
    await pay.getByRole('button', { name: /Submit Monthly request/ }).click();
    await expect(alice.getByRole('dialog', { name: 'Request sent' })).toContainText('within a short time');
    await alice.getByRole('dialog', { name: 'Request sent' }).getByRole('button', { name: 'Close' }).last().click();
    const st = await (await alice.request.get('/api/premium/status')).json();
    expect(st.isPro).toBe(false);
    expect(st.pending.plan).toBe('monthly');
    // a second open request is refused
    const csrf = await csrfOf(alice);
    const again = await alice.request.post('/api/premium/subscribe', { multipart: { plan: 'yearly', pricing_plan_id: '1', receipt: { name: 'r.png', mimeType: 'image/png', buffer: png } }, headers: { 'X-CSRF-Token': csrf } });
    expect(again.status()).toBe(409);
    // Super Admin reviews it
    await admin.goto('/superadmin/subscriptions');
    const card = admin.locator('.fb-card', { hasText: 'alice@e2e.test' }).first();
    await expect(card).toContainText('Pending verification');
    await expect(card.locator('img')).toBeVisible();
    await card.getByRole('button', { name: 'Approve payment' }).click();
    await admin.getByRole('dialog', { name: 'Please confirm' }).getByRole('button', { name: 'Confirm' }).click();
    await expect(admin.locator('.fb-card', { hasText: 'alice@e2e.test' })).toHaveCount(0); // leaves the "waiting" list
    await expect.poll(async () => (await (await alice.request.get('/api/premium/status')).json()).isPro).toBe(true);
    // Pro: limits and locked menus no longer apply
    const bm = await alice.request.post('/api/bookmarks', { data: { name: 'pro bookmark', research_url: '/parameters' }, headers: { 'X-CSRF-Token': csrf } });
    expect(bm.status()).toBeLessThan(300);
    expect((await alice.request.get('/api/search?q=abc')).status()).toBe(200);
    await alice.goto('/compare');
    await expect(alice.getByRole('heading', { name: 'Pro feature' })).toHaveCount(0);
    await expect(alice.getByRole('button', { name: /^.*Pro$/ }).first()).toBeVisible();
    // cancel
    await admin.goto('/superadmin/subscriptions');
    await admin.getByLabel('Status filter').selectOption('active');
    await admin.locator('.fb-card', { hasText: 'alice@e2e.test' }).first().getByRole('button', { name: 'Cancel subscription' }).click();
    await admin.getByRole('dialog', { name: 'Please confirm' }).getByRole('button', { name: 'Confirm' }).click();
    await expect.poll(async () => (await (await alice.request.get('/api/premium/status')).json()).isPro).toBe(false);
    expect((await alice.request.get('/api/search?q=abc')).status()).toBe(402);
    await alice.request.delete(`/api/bookmarks/${(await bm.json()).id}`, { headers: { 'X-CSRF-Token': csrf } });
    // back to defaults for the remaining tests
    await setCfg({});
    await expect.poll(async () => (await alice.request.get('/api/search?q=abc')).status()).toBe(200);
  });

  test('payments ledger: activation recorded one; add, search, edit and delete; normal users are blocked', async () => {
    expect((await alice.request.get('/api/premium-admin/payments')).status()).toBe(403);
    await admin.goto('/superadmin/payments');
    await expect(admin.getByRole('heading', { name: 'Payments' })).toBeVisible();
    // the monthly subscription activated earlier was recorded automatically
    const auto = admin.locator('tbody tr', { hasText: 'alice@e2e.test' });
    await expect(auto).toHaveCount(1);
    await expect(auto).toContainText('৳99');
    // add
    await admin.getByRole('button', { name: '+ Add payment' }).click();
    const dlg = admin.getByRole('dialog', { name: 'Add payment' });
    await dlg.getByLabel('Amount (৳)').fill('450');
    await dlg.getByLabel('Method').selectOption('bank');
    await dlg.getByLabel('Payer name').fill('Rahim Uddin');
    await dlg.getByLabel('Transaction ID').fill('TRX-E2E-7788');
    await dlg.getByLabel('User e-mail').fill('nobody@e2e.test');
    await dlg.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dlg.getByRole('alert')).toContainText('No user with this e-mail');
    await dlg.getByLabel('User e-mail').fill('');
    await dlg.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dlg).toBeHidden();
    // search by transaction id and by payer name
    await admin.getByLabel('Search payments').fill('TRX-E2E-7788');
    const row = admin.locator('tbody tr', { hasText: 'Rahim Uddin' });
    await expect(row).toHaveCount(1);
    await expect(admin.locator('tbody tr')).toHaveCount(1);
    await expect(row).toContainText('৳450');
    await expect(row).toContainText('Bank');
    // edit
    await row.getByRole('button', { name: 'Edit' }).click();
    const ed = admin.getByRole('dialog', { name: 'Edit payment' });
    await ed.getByLabel('Amount (৳)').fill('460');
    await ed.getByLabel('Status').selectOption('refunded');
    await ed.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(admin.locator('tbody tr', { hasText: 'Rahim Uddin' })).toContainText('৳460');
    await expect(admin.locator('tbody tr', { hasText: 'Rahim Uddin' })).toContainText('Refunded');
    // filters
    await admin.getByLabel('Search payments').fill('');
    await admin.getByLabel('Method filter').selectOption('bank');
    await expect(admin.locator('tbody tr', { hasText: 'alice@e2e.test' })).toHaveCount(0);
    await admin.getByLabel('Method filter').selectOption('');
    // delete (confirmation modal)
    await admin.getByLabel('Search payments').fill('TRX-E2E-7788');
    await admin.locator('tbody tr', { hasText: 'Rahim Uddin' }).getByRole('button', { name: 'Delete' }).click();
    await confirmModal(admin);
    await expect(admin.getByText('No payment matches the search.')).toBeVisible();
  });

  test('Super Admin can sign in as a user with one click and return to the admin session', async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: 'http://127.0.0.1:3077', viewport: { width: 1600, height: 900 }, storageState: await adminCtx.storageState() });
    const p = await ctx.newPage();
    await p.goto('/superadmin/users');
    const row = p.locator('tbody tr', { hasText: 'alice@e2e.test' });
    await expect(row).toBeVisible();
    // not offered for the admin's own row
    await expect(p.locator('tbody tr', { hasText: ADMIN.email }).getByRole('button', { name: 'Login as' })).toHaveCount(0);
    await row.getByRole('button', { name: 'Login as' }).click();
    await confirmModal(p);
    await expect(p.locator('.impersonation-bar')).toContainText('alice@e2e.test');
    const me = await (await p.request.get('/api/auth/me')).json();
    expect(me.user.email).toBe('alice@e2e.test');
    expect(me.user.role).toBe('user');
    expect(me.impersonation.byEmail).toBe(ADMIN.email);
    // acts as a normal user: no admin API, no admin button, no password change
    expect((await p.request.get('/api/admin/users')).status()).toBe(403);
    await expect(p.getByRole('link', { name: 'Superadmin Panel' })).toHaveCount(0);
    await expect(p.getByRole('button', { name: 'Get Pro' }).or(p.getByRole('button', { name: /Get Pro/ })).first()).toBeVisible();
    expect((await p.request.post('/api/auth/change-password', { data: { currentPassword: 'x', newPassword: 'y', confirmPassword: 'y' }, headers: { 'X-CSRF-Token': me.csrfToken } })).status()).toBe(403);
    // return to admin
    await p.getByRole('button', { name: 'Return to admin' }).click();
    await expect(p.locator('.impersonation-bar')).toHaveCount(0);
    const back = await (await p.request.get('/api/auth/me')).json();
    expect(back.user.email).toBe(ADMIN.email);
    expect(back.impersonation).toBeNull();
    expect((await p.request.get('/api/admin/users')).status()).toBe(200);
    await ctx.close();
  });

  test('search is forgiving: words copied from a page image (typos, missing words, other case/order) still find the page', async () => {
    const find = async (q: string) => (await (await alice.request.get('/api/search', { params: { q } })).json());
    // take a real sentence from a stored manual page
    const base = await find('frequency command source');
    expect(base.pages.length).toBeGreaterThan(0);
    const page = base.pages[0];
    const clean = (page.snippet as string).replace(/\[\[|\]\]| … /g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter((w) => /^[A-Za-z]{4,}$/.test(w));
    expect(clean.length).toBeGreaterThan(5);
    const seq = clean.slice(0, 8);
    // exact words, a typo in two words, one word missing, shouting and reversed order: the same page must still come back
    const variants = [
      seq.join(' '),
      seq.map((w, i) => (i % 3 === 1 ? w.slice(0, 2) + w.slice(3) : w)).join(' '),
      seq.filter((_, i) => i !== 2).join(' '),
      seq.join(' ').toUpperCase(),
      [...seq].reverse().join(' '),
    ];
    for (const v of variants) {
      const r = await find(v);
      expect(r.pages.map((x: any) => x.page_id), `query: ${v}`).toContain(page.page_id);
    }
    // a split / joined word and a plural still match
    expect((await find('over current')).pages.length).toBeGreaterThan(0);
    expect((await find('overcurrent')).pages.length).toBeGreaterThan(0);
    expect((await find('carier frequencies')).pages.length).toBeGreaterThan(0);
    // junk finds nothing and does not fail
    const none = await find('qzxqzxqzx');
    expect(none.pages).toEqual([]);
    // manual topics (faults, wiring ...) are searched too
    const t = await find('overcurrent fault remedy');
    expect(Array.isArray(t.topics)).toBe(true);
    // the header search box shows the pages
    await alice.goto('/');
    await alice.getByLabel('Global search').fill(seq.slice(0, 5).join(' ').toUpperCase());
    await expect(alice.getByRole('heading', { name: /Manual text/ })).toBeVisible();
  });

  test('search: "@" suggests models; Tab picks one (several allowed) and the search runs only in their manuals', async () => {
    const models = (await (await alice.request.get('/api/models')).json()) as { id: number; name: string; brand: string }[];
    expect(models.length).toBeGreaterThan(1);
    const [m1, m2] = models;
    await alice.goto('/');
    const box = alice.getByLabel('Global search');
    await box.fill('@');
    const list = alice.getByRole('listbox', { name: 'VFD models' });
    await expect(list).toBeVisible();
    expect(await list.getByRole('option').count()).toBeGreaterThan(1);
    // partial name, then Tab
    const partial = m1.name.replace(/\s*\(.*$/, '').slice(0, 5);
    await box.fill(`@${partial}`);
    await expect(list.getByRole('option').first()).toBeVisible();
    await box.press('Tab');
    await expect(alice.locator('.gs-chip')).toHaveCount(1);
    await expect(box).toHaveValue('');
    // a second VFD
    await box.fill(`@${m2.name.replace(/\s*\(.*$/, '').slice(0, 5)}`);
    await box.press('Enter');
    await expect(alice.locator('.gs-chip')).toHaveCount(2);
    // Backspace on an empty box removes the last chip
    await box.press('Backspace');
    await expect(alice.locator('.gs-chip')).toHaveCount(1);
    // a search now runs inside the picked manual only
    await box.fill('frequency');
    await expect(alice.getByText(/results? for “frequency” in/)).toBeVisible();
    const docs = (await (await alice.request.get('/api/documents')).json()) as { id: number; models: { id: number }[] }[];
    const ofModel = new Set(docs.filter((d) => d.models.some((m) => m.id === m1.id)).map((d) => d.id));
    const scoped = await (await alice.request.get('/api/search', { params: { q: 'frequency', models: String(m1.id) } })).json();
    expect(scoped.pages.length).toBeGreaterThan(0);
    for (const pg of scoped.pages) expect(ofModel.has(pg.document_id)).toBe(true);
    for (const x of [...scoped.parameters, ...scoped.registers]) expect(x.model).toBe(m1.name);
    // two models at once
    const both = await (await alice.request.get('/api/search', { params: { q: 'frequency', models: `${m1.id},${m2.id}` } })).json();
    const ofBoth = new Set(docs.filter((d) => d.models.some((m) => m.id === m1.id || m.id === m2.id)).map((d) => d.id));
    for (const pg of both.pages) expect(ofBoth.has(pg.document_id)).toBe(true);
    // Esc twice in a row clears the text and the chips
    await box.press('Escape');
    await box.press('Escape');
    await expect(box).toHaveValue('');
    await expect(alice.locator('.gs-chip')).toHaveCount(0);
    // the clear button does the same
    await box.fill('@');
    await box.press('Tab');
    await expect(alice.locator('.gs-chip')).toHaveCount(1);
    await alice.getByRole('button', { name: 'Clear search' }).click();
    await expect(alice.locator('.gs-chip')).toHaveCount(0);
  });

  test('Super Admin: a manual page opened from search or from a note reopens on the "Searchable text" tab; normal users have no such tab', async () => {
    await enableSearchableText(admin);
    const hit = (await (await admin.request.get('/api/search', { params: { q: 'frequency' } })).json()).pages[0];
    // search result link
    await admin.goto('/');
    await admin.getByLabel('Global search').fill('frequency');
    await admin.getByRole('link', { name: new RegExp(`Page ${hit.printed_page || hit.page_index}`) }).first().waitFor();
    expect(await admin.locator('.sr-row[href*="/library/revision/"]').first().getAttribute('href')).toContain('?tab=text');
    // the page address decides the tab
    await admin.goto(`/library/revision/${hit.revision_id}/page/${hit.page_index}?tab=text`);
    await expect(admin.getByRole('button', { name: 'Searchable text' })).toHaveClass(/active/);
    await expect(admin.getByRole('button', { name: 'Page image' })).not.toHaveClass(/active/);
    // turning the page keeps the tab
    await admin.getByRole('button', { name: 'Next page →' }).click();
    await expect(admin).toHaveURL(/tab=text/);
    await expect(admin.getByRole('button', { name: 'Searchable text' })).toHaveClass(/active/);
    // switching tabs is reflected in the address (so bookmarks and notes made here remember it)
    await admin.getByRole('button', { name: 'Page image' }).click();
    await expect(admin).not.toHaveURL(/tab=text/);
    await admin.getByRole('button', { name: 'Searchable text' }).click();
    await expect(admin).toHaveURL(/tab=text/);
    // without the parameter the page opens on the image
    await admin.goto(`/library/revision/${hit.revision_id}/page/${hit.page_index}`);
    await expect(admin.getByRole('button', { name: 'Page image' })).toHaveClass(/active/);
    // normal users only get the page image (the text tab is for functional analysis)
    await alice.goto(`/library/revision/${hit.revision_id}/page/${hit.page_index}?tab=text`);
    await expect(alice.getByRole('button', { name: 'Next page →' })).toBeVisible();
    await expect(alice.getByRole('button', { name: 'Searchable text' })).toHaveCount(0);
    await expect(alice.locator('.page-img-wrap')).toBeVisible();
  });
});

test.describe('theme & accessibility basics', () => {
  test('strict monochrome UI: sidebar/background use only neutral grays', async () => {
    await admin.goto('/');
    const colors = await admin.evaluate(() => {
      const cs = (s: string) => getComputedStyle(document.querySelector(s)!);
      return [cs('body').backgroundColor, cs('body').color, cs('.sidebar').backgroundColor, cs('.nav-link').color];
    });
    for (const c of colors) {
      const m = c.match(/\d+/g)!.map(Number);
      expect(Math.max(m[0], m[1], m[2]) - Math.min(m[0], m[1], m[2])).toBeLessThanOrEqual(2); // r≈g≈b
    }
  });

  test('pagination bar is sticky and answers the arrow keys', async () => {
    await admin.goto('/parameters?limit=2');
    await admin.getByRole('link', { name: /go to Dashboard/i }).click(); // sidebar logo/title goes home
    await expect(admin).toHaveURL(/\/$/);
    await admin.goto('/parameters?limit=2');
    await admin.setViewportSize({ width: 1400, height: 420 }); // short window: menu scrolls, user box stays pinned
    const ub = await admin.locator('.userbox').boundingBox();
    expect(Math.abs(ub!.y + ub!.height - 420)).toBeLessThan(2);
    await admin.setViewportSize({ width: 1600, height: 900 });
    await expect(admin.getByText(/Page 1 of/)).toBeVisible();
    expect(await admin.locator('.pager').evaluate((e) => getComputedStyle(e).position)).toBe('sticky');
    await expect(admin.getByRole('button', { name: '← Prev' })).toHaveAttribute('title', /Previous page/);
    await admin.locator('h1').click();
    await admin.keyboard.press('ArrowRight');
    await expect(admin.getByText(/Page 2 of/)).toBeVisible();
    await admin.keyboard.press('ArrowLeft');
    await expect(admin.getByText(/Page 1 of/)).toBeVisible();
    await admin.keyboard.press('3'); // number jump (waits briefly for more digits)
    await expect(admin.getByText(/Page 3 of/)).toBeVisible();
    await admin.keyboard.press('0'); // 0 = first page
    await expect(admin.getByText(/Page 1 of/)).toBeVisible();
    await admin.keyboard.press('9');
    await admin.keyboard.press('9');
    await admin.keyboard.press('9'); // unavailable page: ignored
    await expect(admin.getByText(/only \d+ page/)).toBeVisible();
    await admin.waitForTimeout(1000);
    await expect(admin.getByText(/Page 1 of/)).toBeVisible();
  });

  test('Send message: user submits a complaint with an image; Super Admin sees it and sets status; user sees the note', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
    await alice.goto('/parameters');
    await alice.getByRole('button', { name: 'Send message' }).click();
    const dlg = alice.getByRole('dialog', { name: 'Send message' });
    await expect(dlg.getByRole('radio', { name: /Request/ })).toBeChecked();
    await dlg.getByText('Complaint', { exact: true }).click();
    await expect(dlg.getByRole('radio', { name: /Complaint/ })).toBeChecked();
    await dlg.getByLabel(/Phone number/).fill('+880 1711-000000');
    await dlg.getByLabel(/^Email/).fill('contact@example.test');
    await dlg.getByLabel('Your message').fill('E2E complaint: a value looks wrong');
    await dlg.getByLabel('Attach images').setInputFiles({ name: 'shot.png', mimeType: 'image/png', buffer: png });
    await expect(dlg.getByAltText('shot.png')).toBeVisible();
    await dlg.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(dlg.getByRole('status')).toContainText('Sent');
    await dlg.getByRole('button', { name: 'Close', exact: true }).last().click();
    // Super Admin: new menu + the message with its image
    await admin.goto('/admin/requests');
    const card = admin.locator('.fb-card', { hasText: 'E2E complaint: a value looks wrong' });
    await expect(card).toBeVisible();
    await expect(card.getByText('Complaint', { exact: true })).toBeVisible();
    await expect(card.locator('img')).toBeVisible();
    await expect(card).toContainText('+880 1711-000000');
    await expect(card).toContainText('contact@example.test');
    await card.getByLabel('Status').selectOption('in_progress');
    await card.getByLabel('Admin note').fill('Looking into it');
    await card.getByRole('button', { name: 'Save note' }).click();
    // user sees status and note
    await alice.reload();
    await alice.getByRole('button', { name: 'Send message' }).click();
    await alice.getByRole('tab', { name: 'My messages' }).click();
    await expect(alice.getByText('Looking into it')).toBeVisible();
    await expect(alice.getByText('In progress')).toBeVisible();
    await alice.keyboard.press('Escape');
    // normal users have no access to the admin page
    expect((await alice.request.get('/api/feedback')).status()).toBe(403);
  });

  test('personal categories: private per user, same name allowed across users, system names rejected, assign from table and details', async () => {
    const sys = (await (await alice.request.get('/api/taxonomy')).json())[0].name as string;
    await alice.goto('/parameters');
    await alice.getByRole('button', { name: '+ Add category' }).click();
    const dlg = alice.getByRole('dialog', { name: 'My categories' });
    await dlg.getByLabel('New category name').fill(sys.toUpperCase()); // case-insensitive clash with a system category
    await dlg.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(dlg.getByRole('alert')).toContainText('system category');
    await dlg.getByLabel('New category name').fill('My Favourites');
    await dlg.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(dlg.locator('.mycat')).toHaveCount(1);
    await dlg.getByLabel('New category name').fill('my   favourites'); // duplicate for the same user
    await dlg.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(dlg.getByRole('alert')).toContainText('already have');
    await dlg.getByRole('button', { name: 'Close', exact: true }).last().click();
    // sidebar shows it highlighted
    const navItem = alice.locator('.sidebar a.nav-link.mine', { hasText: 'My Favourites' });
    await expect(navItem).toBeVisible();
    // another user can create the same name and does not see alice's
    const bobCat = await bob.request.post('/api/my-categories', { data: { name: 'My Favourites' }, headers: { 'X-CSRF-Token': (await (await bob.request.get('/api/auth/me')).json()).csrfToken } });
    expect(bobCat.status()).toBe(201);
    const bobList = (await (await bob.request.get('/api/my-categories')).json()).rows;
    expect(bobList).toHaveLength(1);
    // assign from the Action column of the table
    await alice.reload();
    const row = alice.locator('tbody tr').first();
    await row.getByRole('button', { name: /^Add|\d/ }).last().click();
    await alice.getByRole('dialog', { name: 'My categories' }).getByLabel(/My Favourites/).check();
    await expect(row.locator('.cat-btn.has')).toBeVisible();
    await alice.keyboard.press('Escape');
    // list filtered by the personal category
    await navItem.click();
    await expect(alice).toHaveURL(/\/my\/\d+$/);
    await expect(alice.locator('tbody tr')).toHaveCount(1);
    // details view can assign too
    await alice.locator('tbody tr a').first().click();
    await expect(alice.getByLabel(/My Favourites/)).toBeChecked();
    // bob's own category list is separate and his filter for alice's category id returns nothing
    const aliceCatId = (await (await alice.request.get('/api/my-categories')).json()).rows[0].id;
    const asBob = await (await bob.request.get(`/api/parameters?ucat=${aliceCatId}`)).json();
    expect(asBob.total).toBe(0);
    // cleanup
    const csrfA = (await (await alice.request.get('/api/auth/me')).json()).csrfToken;
    await alice.request.delete(`/api/my-categories/${aliceCatId}`, { headers: { 'X-CSRF-Token': csrfA } });
    const csrfB = (await (await bob.request.get('/api/auth/me')).json()).csrfToken;
    await bob.request.delete(`/api/my-categories/${bobList[0].id}`, { headers: { 'X-CSRF-Token': csrfB } });
  });

  test('sidebar gear next to "+ Add category" opens Settings on the My categories tab', async () => {
    await alice.goto('/parameters');
    await alice.getByRole('button', { name: 'Manage my categories in Settings' }).click();
    const dlg = alice.getByRole('dialog', { name: 'Settings' });
    await expect(dlg.getByRole('tab', { name: 'My categories' })).toHaveAttribute('aria-selected', 'true');
    await dlg.getByRole('button', { name: 'Close settings' }).click();
    await expect(dlg).toBeHidden();
  });

  test('Settings → My categories: create, rename and delete own categories', async () => {
    await alice.goto('/parameters');
    await alice.getByRole('button', { name: 'Settings', exact: true }).click();
    const dlg = alice.getByRole('dialog', { name: 'Settings' });
    await dlg.getByRole('tab', { name: 'My categories' }).click();
    await dlg.getByLabel('New category name').fill('Temp Cat');
    await dlg.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(dlg.locator('.mycat')).toHaveCount(1);
    await expect(alice.locator('.sidebar a.nav-link.mine', { hasText: 'Temp Cat' })).toBeVisible(); // sidebar follows
    // priority order: a second category, then move it up; the sidebar follows
    await dlg.getByLabel('New category name').fill('Second Cat');
    await dlg.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(dlg.locator('.mycat')).toHaveCount(2);
    await dlg.getByRole('button', { name: 'Move Second Cat up' }).click();
    await expect(dlg.locator('.mycat').first()).toContainText('Second Cat');
    await expect(alice.locator('.sidebar a.nav-link.mine').first()).toContainText('Second Cat');
    await alice.reload();
    await alice.getByRole('button', { name: 'Settings', exact: true }).click();
    await alice.getByRole('dialog', { name: 'Settings' }).getByRole('tab', { name: 'My categories' }).click();
    await expect(alice.getByRole('dialog', { name: 'Settings' }).locator('.mycat').first()).toContainText('Second Cat'); // persisted
    await dlg.locator('.mycat', { hasText: 'Second Cat' }).getByRole('button', { name: 'Delete', exact: true }).click();
    await alice.getByRole('dialog', { name: 'Please confirm' }).getByRole('button', { name: 'Delete' }).click();
    await expect(dlg.locator('.mycat')).toHaveCount(1);
    await dlg.getByRole('button', { name: 'Rename' }).click();
    await dlg.getByLabel('Category name', { exact: true }).fill('Temp Renamed');
    await dlg.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dlg.locator('.mycat')).toContainText('Temp Renamed');
    await dlg.locator('.mycat').getByRole('button', { name: 'Delete', exact: true }).click();
    await alice.getByRole('dialog', { name: 'Please confirm' }).getByRole('button', { name: 'Delete' }).click();
    await expect(dlg.locator('.mycat')).toHaveCount(0);
    await expect(alice.locator('.sidebar a.nav-link.mine')).toHaveCount(0);
    await dlg.getByRole('button', { name: 'Close settings' }).click();
    await expect(dlg).toBeHidden();
  });

  test('Basic Parameters is the first system category in the sidebar and filters its own parameters', async () => {
    await admin.goto('/parameters');
    const subs = admin.locator('.sidebar a.nav-link.sub:not(.mine)');
    await expect(subs.first()).toHaveText('Basic Parameters');
    await expect(subs.nth(1)).toHaveText('Frequency Configuration');
    await expect(admin.locator('.sidebar a.nav-link', { hasText: 'Motor & Electrical' })).toHaveCount(0);
    await subs.first().click();
    await expect(admin).toHaveURL(/\/kb\/basic-parameters$/);
    await expect(admin.getByRole('heading', { level: 1, name: 'Basic Parameters' })).toBeVisible();
    const res = await (await admin.request.get('/api/parameters?category=basic-parameters&limit=500')).json();
    const all = await (await admin.request.get('/api/parameters?limit=500')).json();
    expect(res.total).toBeLessThanOrEqual(all.total);
    // per model, the frequency source and the run-command source are the first two rows
    const byModel = new Map<number, string[]>();
    for (const r of res.rows) byModel.set(r.model_id, [...(byModel.get(r.model_id) ?? []), r.function_slug]);
    for (const slugs of byModel.values()) {
      const lead = ['frequency-source', 'command-source'].filter((x) => slugs.includes(x));
      expect(slugs.slice(0, lead.length)).toEqual(lead);
    }
  });

  test('comparison: a model keeps all its cells when another model is added; manual-backed related parameters are shown', async () => {
    const models: any[] = await (await admin.request.get('/api/models')).json();
    const delta = models.find((m) => /^VFD-EL/.test(m.name));
    test.skip(!delta, 'Delta VFD-EL is not part of the seeded data');
    const other = models.find((m) => m.id !== delta.id)!;
    const solo = await (await admin.request.get(`/api/compare?models=${delta.id}`)).json();
    const both = await (await admin.request.get(`/api/compare?models=${delta.id},${other.id}`)).json();
    const cellsOf = (c: any) => new Map<string, string>(c.rows.map((r: any) => [r.function.slug, r.cells[delta.id].map((x: any) => x.kind + x.id).join(',')]));
    const a = cellsOf(solo);
    const b = cellsOf(both);
    for (const [slug, cell] of a) if (cell) expect(b.get(slug), `Delta cell for ${slug} must not change when another model is added`).toBe(cell);
    // Delta documents rated motor frequency/voltage only through Pr.01.01 / Pr.01.02: shown as related, with the manual's wording
    const row = both.rows.find((r: any) => r.function.slug === 'rated-motor-frequency');
    if (row) {
      const c0 = row.cells[delta.id][0];
      expect(c0.code).toBe('01.01');
      expect(c0.linked).toBeTruthy();
      expect(c0.equivalence_note).toContain('rated frequency of the motor');
    }
  });

  test('highlight and comment work on any page text, including list tables', async () => {
    await alice.goto('/parameters?limit=5');
    const cell = alice.locator('tbody tr').first().locator('td').nth(2); // the "Name" cell
    await expect(cell).toBeVisible();
    const word = ((await cell.innerText()).match(/[A-Za-z]{3,}/) ?? ['x'])[0];
    await selectText(cell, word);
    await alice.getByRole('button', { name: 'Highlight', exact: true }).click();
    await expect.poll(() => alice.evaluate(() => (CSS as any).highlights.size)).toBeGreaterThan(0);
    await alice.reload();
    await expect(alice.locator('tbody tr').first()).toBeVisible();
    await expect.poll(() => alice.evaluate(() => (CSS as any).highlights.size)).toBeGreaterThan(0); // persisted
    // click the highlighted text → annotation panel
    const box = await alice.evaluate(() => {
      const r = Array.from((CSS as any).highlights.values())[0] as any;
      const rect = Array.from(r)[0] ? (Array.from(r)[0] as Range).getBoundingClientRect() : null;
      return rect && { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    });
    await alice.mouse.click(box!.x, box!.y);
    const dlg = alice.getByRole('dialog', { name: /Annotations/ });
    await expect(dlg).toBeVisible();
    await dlg.getByRole('button', { name: 'Delete annotation' }).click();
    await alice.getByRole('dialog', { name: 'Please confirm' }).getByRole('button', { name: 'Confirm' }).click();
    await expect.poll(() => alice.evaluate(() => (CSS as any).highlights.size)).toBe(0);
  });

  test('Save and Notes are button groups; the right button lists saved bookmarks / my notes in a modal', async () => {
    await admin.goto(paramUrl);
    await expect(admin.getByRole('group', { name: 'Bookmarks' })).toBeVisible();
    await expect(admin.getByRole('group', { name: 'Notes' })).toBeVisible();
    await admin.getByRole('button', { name: 'Show saved bookmarks' }).click();
    const b = admin.getByRole('dialog', { name: 'Saved bookmarks' });
    await expect(b).toBeVisible();
    await b.getByRole('button', { name: 'Close', exact: true }).first().click();
    await expect(b).toBeHidden();
    await admin.getByRole('button', { name: 'Show my notes' }).click();
    const n = admin.getByRole('dialog', { name: 'My notes' });
    await expect(n).toBeVisible();
    await n.getByRole('button', { name: 'All pages' }).click();
    await admin.keyboard.press('Escape');
    await expect(n).toBeHidden();
  });

  test('Ctrl + ; collapses and expands all sidebar groups', async () => {
    await admin.goto('/parameters');
    const btn = admin.locator('.nav-all');
    const before = await btn.getAttribute('aria-label');
    await admin.keyboard.press('Control+;');
    await expect(btn).not.toHaveAttribute('aria-label', before!);
    await admin.keyboard.press('Control+;');
    await expect(btn).toHaveAttribute('aria-label', before!);
  });

  test('manual topics are separate sidebar menus, each with its own page; topics list their manual pages', async () => {
    await admin.goto('/parameters');
    const side = admin.locator('.sidebar');
    if ((await admin.locator('.nav-all').getAttribute('aria-label')) === 'Expand all groups') await admin.keyboard.press('Control+;'); // make sure every group is open
    await expect(side.getByText('Troubleshooting & Manual Topics')).toHaveCount(0);
    for (const l of ['Faults / Alarms', 'Warnings', 'Troubleshooting', 'Wiring & Terminals', 'Installation', 'Safety', 'Specifications', 'Communication', 'Maintenance', 'Notes']) await expect(side.getByRole('link', { name: l, exact: true })).toBeVisible();
    await side.getByRole('link', { name: 'Wiring & Terminals', exact: true }).click();
    await expect(admin).toHaveURL(/\/knowledge\/wiring$/);
    await expect(admin.getByRole('heading', { level: 1, name: 'Wiring & Terminals' })).toBeVisible();
    const api = await (await admin.request.get('/api/knowledge?kind=wiring&limit=50')).json();
    for (const r of api.rows) expect(r.pages.length).toBeGreaterThanOrEqual(1); // every topic keeps at least its primary page
    await admin.goto('/knowledge');
    await expect(admin).toHaveURL(/\/knowledge\/fault$/);
  });

  test('model tabs: selection persists across reload and pages; alias set in full-screen settings; sidebar collapses', async () => {
    await admin.goto('/parameters');
    const tabs = admin.locator('.model-tabs button');
    await expect(tabs.nth(1)).toBeVisible();
    const total = async () => (await admin.locator('.row span.small-text').first().textContent())!.match(/(\d+) records/)![1];
    const all = Number(await total());
    await tabs.nth(1).click();
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect.poll(async () => Number(await total())).toBeLessThan(all);
    await admin.reload();
    await expect(admin.locator('.model-tabs button[aria-selected="true"]')).toHaveText(await tabs.nth(1).textContent() as string);
    await admin.goto('/modbus/registers'); // selection applies on other pages too
    await expect(admin.locator('.model-tabs button').nth(1)).toHaveAttribute('aria-selected', 'true');
    // alias in the full-screen settings modal
    await admin.getByRole('button', { name: 'Settings', exact: true }).click();
    const dlg = admin.getByRole('dialog', { name: 'Settings' });
    await expect(dlg).toBeVisible();
    await dlg.getByRole('tab', { name: 'Model aliases' }).click();
    const alias = dlg.locator('input[aria-label^="Alias for"]').first();
    await alias.fill('Q9');
    await alias.blur();
    const firstRow = async () => (await dlg.locator('tbody tr').first().locator('td').nth(2).textContent())!;
    const before = await firstRow();
    await dlg.getByRole('button', { name: /^Move .* down$/ }).first().click();
    await expect.poll(firstRow).not.toBe(before);
    await dlg.getByRole('button', { name: 'Close settings' }).click();
    await expect(dlg).toBeHidden(); // wait for the close animation to finish
    await expect(admin.locator('.model-tabs button').nth(2)).toHaveText('Q9'); // moved-down model is now the 2nd model tab
    const selBtn = admin.locator('.model-tabs button[aria-selected="true"]');
    await selBtn.hover();
    const selTip = await admin.getByRole('tooltip').textContent(); // standard tooltip (not a native title attribute); page title = tooltip text
    expect(await selBtn.getAttribute('title')).toBeNull();
    await expect(admin).toHaveTitle(`${selTip} · VFD Knowledge Base`);
    await admin.getByRole('button', { name: 'Settings', exact: true }).click();
    await expect(dlg.getByRole('tab', { name: 'Model aliases' })).toHaveAttribute('aria-selected', 'true'); // opens on this tab
    await dlg.getByRole('button', { name: /^Move .* up$/ }).nth(1).click(); // back to the original order
    await expect.poll(firstRow).toBe(before);
    await admin.waitForTimeout(1000); // let the saved order come back from the server before the next change
    const sw = dlg.locator('tbody tr').nth(1).getByRole('switch'); // the header switch is "all models"
    await expect(dlg.locator('tbody tr').nth(1).locator('.badge')).toHaveText('On');
    await sw.click();
    await expect(dlg.locator('tbody tr').nth(1).locator('.badge')).toHaveText('Off');
    await sw.click();
    await expect(dlg.locator('tbody tr').nth(1).locator('.badge')).toHaveText('On');
    await dlg.getByRole('button', { name: 'Close settings' }).click();
    await expect(admin.locator('.model-tabs button', { hasText: 'Q9' })).toBeVisible();
    // sidebar collapse persists
    await admin.getByRole('button', { name: 'Collapse sidebar' }).click();
    await expect.poll(async () => admin.locator('.sidebar').evaluate((e) => e.getBoundingClientRect().width)).toBe(0);
    await admin.reload();
    await expect(admin.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();
    await admin.getByRole('button', { name: 'Expand sidebar' }).click();
    await admin.locator('.model-tabs button').first().click(); // back to All
  });

  test('UI settings: verification/evidence dropdowns are hidden by default and switchable', async () => {
    await admin.goto('/parameters');
    await expect(admin.getByLabel('Search parameters')).toBeVisible();
    await expect(admin.getByLabel('Verification status')).toHaveCount(0);
    await expect(admin.getByLabel('Evidence status')).toHaveCount(0);
    await admin.getByRole('button', { name: 'Settings', exact: true }).click();
    const dlg = admin.getByRole('dialog', { name: 'Settings' });
    await dlg.getByRole('tab', { name: 'UI settings' }).click();
    await dlg.getByRole('switch', { name: 'Show verification dropdown' }).click();
    await dlg.getByRole('switch', { name: 'Show evidence dropdown' }).click();
    await dlg.getByRole('button', { name: 'Close settings' }).click();
    await expect(dlg).toBeHidden();
    await expect(admin.getByLabel('Verification status')).toBeVisible();
    await expect(admin.getByLabel('Evidence status')).toBeVisible();
    await admin.reload(); // persisted
    await expect(admin.getByLabel('Verification status')).toBeVisible();
    // switch both back off
    await admin.getByRole('button', { name: 'Settings', exact: true }).click();
    await dlg.getByRole('tab', { name: 'UI settings' }).click();
    await dlg.getByRole('switch', { name: 'Show verification dropdown' }).click();
    await dlg.getByRole('switch', { name: 'Show evidence dropdown' }).click();
    await dlg.getByRole('button', { name: 'Close settings' }).click();
    await expect(dlg).toBeHidden();
    await expect(admin.getByLabel('Verification status')).toHaveCount(0);
  });

  test('keyboard: help icon opens on Enter and closes on Escape; dialogs are labelled', async () => {
    await admin.goto(paramUrl);
    const info = admin.getByRole('button', { name: /Help:/ }).first();
    await info.focus();
    await admin.keyboard.press('Enter');
    await expect(admin.getByRole('dialog').first()).toBeVisible();
    await admin.keyboard.press('Escape');
    await expect(admin.getByRole('dialog')).toHaveCount(0);
  });
});
