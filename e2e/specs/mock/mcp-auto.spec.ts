import { expect, test } from '@playwright/test';
import type { Page, Response } from '@playwright/test';
import { NEW_CHAT_PATH, messagesView, mockReply, sendMessage } from './helpers';
import { composerApprovalPanel, uniqueLabel } from './approvals.helpers';

/** `e2e-mcp-auto` in e2e/config/librechat.e2e.yaml brings in `e2e-memory` by itself, and its
 *  `toolApproval.mcpAuto` confirms destructive tools once per conversation. The fixture server
 *  publishes no hints, so `remember_fact` counts as destructive. */
const SPEC_PATH = `${NEW_CHAT_PATH}?spec=e2e-mcp-auto`;
const CALL_TOOL = 'E2E_STEER_TOOL_REPLY:';

const autoChip = (page: Page) => page.getByRole('button', { name: /MCP auto · \d+/ });
const palette = (page: Page) => page.getByRole('dialog', { name: 'Attach and tools' });
const autoSwitch = (page: Page) =>
  palette(page).getByRole('switch', { name: 'Auto: use connected MCP servers automatically' });
const finished = (page: Page, label: string) =>
  messagesView(page).getByText(new RegExp(`^E2E steer tool reply done ${label}`));

/** `true` instead of the spec's one name, so more servers than `e2e-memory` qualify. */
const considerEveryServer = (page: Page) =>
  page.route('**/api/config', async (route) => {
    const response = await route.fetch();
    const config = await response.json();
    for (const spec of config.modelSpecs?.list ?? []) {
      spec.mcpAuto = spec.name === 'e2e-mcp-auto' ? true : spec.mcpAuto;
    }
    await route.fulfill({ response, json: config });
  });

const toggles = (response: Response) =>
  (response.request().postDataJSON() as { ephemeralAgent?: Record<string, unknown> })
    .ephemeralAgent;

test.describe('MCP servers used automatically', () => {
  test('shows the mode and confirms a destructive tool once per conversation', async ({ page }) => {
    test.setTimeout(120000);
    await page.goto(SPEC_PATH, { timeout: 10000 });
    await expect(autoChip(page)).toBeVisible({ timeout: 20000 });

    await sendMessage(page, `${CALL_TOOL}${uniqueLabel()}`);
    const panel = composerApprovalPanel(page);
    await expect(panel).toBeVisible({ timeout: 30000 });
    await expect(panel).toContainText('This tool can change or delete data');
    await expect(panel).toContainText('Approving remembers this tool');
    await expect(panel.getByRole('button', { name: /always allow/i })).toHaveCount(0);

    await panel.getByRole('button', { name: 'Approve' }).click();
    await panel.getByRole('button', { name: 'Continue' }).click();
    /** The fake model starts over for the resumed turn and gives its ordinary reply. */
    await expect(mockReply(page)).toBeVisible({ timeout: 30000 });
    await expect(
      messagesView(page).getByRole('button', { name: /Ran remember_fact/ }),
    ).toBeVisible();

    const label = uniqueLabel();
    await sendMessage(page, `${CALL_TOOL}${label}`);
    await expect(finished(page, label)).toBeVisible({ timeout: 30000 });
    await expect(panel).toHaveCount(0);
  });

  test('tells a server the user turned on from the automatic ones', async ({ page }) => {
    test.setTimeout(90000);
    await considerEveryServer(page);
    await page.goto(SPEC_PATH, { timeout: 10000 });
    await autoChip(page).click({ timeout: 20000 });
    const dialog = page.getByRole('dialog', { name: 'MCP Servers', exact: true });
    const mode = dialog.getByRole('switch', { name: 'Use connected servers automatically' });
    const card = (title: string) => dialog.getByRole('switch', { name: new RegExp(`^${title}`) });
    await expect(card('E2E Memory')).toBeChecked();
    await expect(card('E2E Memory')).toContainText('Automatic');

    await mode.click();
    await expect(card('E2E Memory')).not.toBeChecked();
    await card('E2E Memory').click();
    await expect(card('E2E Memory')).toBeChecked();
    await mode.click();
    await expect(card('E2E Memory')).toContainText('Selected by you');
    const automatic = dialog.getByRole('switch', { name: /Automatic/ });
    await expect(automatic.first()).toBeChecked();

    await card('E2E Memory').click();
    await expect(card('E2E Memory')).not.toBeChecked();
    await expect(card('E2E Memory')).toContainText('Turned off by you');

    /** The chip that opened the dialog leaves with the mode, so the focus goes to the message. */
    await mode.click();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(autoChip(page)).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: 'Message input' })).toBeFocused();
  });

  test('leaves a server with `mcpAuto: false` to the user', async ({ page }) => {
    test.setTimeout(90000);
    await considerEveryServer(page);
    await page.route('**/api/mcp/servers', async (route) => {
      const response = await route.fetch();
      const servers = await response.json();
      servers['e2e-memory'].mcpAuto = false;
      await route.fulfill({ response, json: servers });
    });
    await page.goto(SPEC_PATH, { timeout: 10000 });
    await autoChip(page).click({ timeout: 20000 });
    const dialog = page.getByRole('dialog', { name: 'MCP Servers', exact: true });
    const card = dialog.getByRole('switch', { name: /^E2E Memory/ });
    await expect(card).not.toBeChecked();
    await expect(card).toContainText('Not automatic');

    await card.click();
    await expect(card).toBeChecked();
    await expect(card).toContainText('Selected by you');
    await card.click();
    await expect(card).not.toBeChecked();
    await expect(card).toContainText('Not automatic');
  });

  test('leaves the servers out once switched off, also after a reload', async ({ page }) => {
    test.setTimeout(120000);
    await page.goto(SPEC_PATH, { timeout: 10000 });
    await expect(autoChip(page)).toBeVisible({ timeout: 20000 });

    await page.getByRole('button', { name: 'Attach and tools' }).click();
    await expect(autoSwitch(page)).toBeChecked();
    /** The word beside the switch is part of it, and using it keeps the list open. */
    await palette(page).getByText('Auto', { exact: true }).click();
    await expect(autoSwitch(page)).not.toBeChecked();
    await page.keyboard.press('Escape');
    await expect(autoChip(page)).toHaveCount(0);

    await page.goto(SPEC_PATH, { timeout: 10000 });
    const response = await sendMessage(page, `${CALL_TOOL}${uniqueLabel()}`);
    expect(toggles(response)?.mcp_auto).toBe(false);
    await expect(
      messagesView(page)
        .getByText(/^E2E steer tool reply unavailable/)
        .first(),
    ).toBeVisible({ timeout: 30000 });
    await expect(autoChip(page)).toHaveCount(0);
  });
});
