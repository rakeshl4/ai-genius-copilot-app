import { expect, test, type Page } from '@playwright/test';
import type { MenuResponse } from '@zava-brew/shared';

// Menu "Add" buttons are labelled "Add <item>"; cart steppers use "Add one <item>".
const addButtons = (page: Page) => page.getByRole('button', { name: /^Add (?!one )/ });
const itemName = async (page: Page, index: number) =>
  (await addButtons(page).nth(index).getAttribute('aria-label'))!.replace(/^Add /, '');

const eligibleDrink = async (page: Page) => {
  const menu = await (await page.request.get('/api/menu')).json() as MenuResponse;
  const category = Object.values(menu).find((items) => items.some((item) => item.takesMilk))!;
  return category.find((item) => item.takesMilk)!;
};

async function selectMilk(page: Page, name: string, milk: string) {
  const selector = page.getByRole('combobox', { name: `Milk for ${name}` });
  await expect(selector).toHaveValue('full-cream');
  const bounds = await selector.boundingBox();
  expect(bounds!.width).toBeGreaterThanOrEqual(44);
  expect(bounds!.height).toBeGreaterThanOrEqual(44);
  await selector.focus();
  await expect(selector).toBeFocused();
  await selector.press('End');
  await selector.press('ArrowUp');
  await expect(selector).toHaveValue('soy');
  await selector.selectOption(milk);
}

test('menu loads and category tabs switch', async ({ page }) => {
  await page.goto('/');
  const tabs = page.getByRole('tab');

  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  await expect(addButtons(page).first()).toBeVisible();

  await tabs.nth(1).click();
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'false');
});

test('places an order and starts a new one (desktop)', async ({ page }) => {
  await page.goto('/');
  const drink = await eligibleDrink(page);
  const first = drink.name;
  const second = await itemName(page, (await itemName(page, 0)) === first ? 1 : 0);

  await page.getByRole('button', { name: `Add ${first}`, exact: true }).click();
  await selectMilk(page, first, 'oat');
  await page.getByRole('button', { name: `Add ${first}`, exact: true }).click();
  await page.getByRole('button', { name: `Add ${second}`, exact: true }).click();

  const cart = page.getByRole('complementary', { name: 'Your order' });
  const lines = cart.getByRole('list', { name: 'Items in your order' }).getByRole('listitem');
  await expect(lines).toHaveCount(2);

  await cart.getByRole('button', { name: `Remove one ${second}` }).click();
  await expect(lines).toHaveCount(1);
  await expect(cart.getByRole('group', { name: `${first} quantity` })).toContainText('2');
  await expect(cart.getByRole('combobox', { name: `Milk for ${first}` })).toHaveValue('oat');

  const total = await cart.locator('.kiosk__total dd').innerText();
  await cart.getByRole('button', { name: 'Place order' }).click();

  await expect(page.getByRole('heading', { level: 1, name: /#\d+/ })).toBeFocused();
  await expect(page.getByText(total)).toBeVisible();
  await expect(page.getByRole('list', { name: 'Your order' })).toContainText(`2 × ${first}`);
  await expect(page.getByRole('list', { name: 'Your order' })).toContainText('Oat milk');

  await page.getByRole('button', { name: /new order/i }).click();
  await expect(page.getByRole('list', { name: 'Items in your order' })).toHaveCount(0);
  await expect(cart.getByRole('button', { name: 'Place order' })).toBeDisabled();
});

test('places an order from the bottom sheet (mobile)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const first = (await eligibleDrink(page)).name;

  await page.getByRole('button', { name: `Add ${first}`, exact: true }).click();
  await page.getByRole('button', { name: 'View order' }).click();

  const sheet = page.getByRole('dialog', { name: 'Your order' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('listitem')).toContainText(first);
  await selectMilk(page, first, 'almond');

  await sheet.getByRole('button', { name: 'Place order' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /#\d+/ })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Your order' })).toContainText('Almond milk');
});

test('shows a retry when the menu fails to load', async ({ page }) => {
  let fail = true;
  await page.route('**/api/menu', (route) =>
    fail ? route.fulfill({ status: 500, json: { error: { code: 'internal', message: 'boom' } } }) : route.fallback(),
  );
  await page.goto('/');

  const alert = page.getByRole('alert');
  await expect(alert).toBeVisible();

  fail = false;
  await alert.getByRole('button', { name: 'Try again' }).click();
  await expect(addButtons(page).first()).toBeVisible();
});
