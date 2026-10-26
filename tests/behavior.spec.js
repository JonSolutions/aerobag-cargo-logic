const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const FRONTEND = process.env.FRONTEND_URL || 'http://localhost:3000';
const BACKEND = process.env.BACKEND_URL || 'http://localhost:5000';

const ARTIFACTS = process.env.ARTIFACTS_DIR || '/logs/artifacts';
try {
  fs.mkdirSync(ARTIFACTS, { recursive: true });
} catch (e) {
  void e;
}

function writeJson(name, data) {
  try {
    fs.writeFileSync(path.join(ARTIFACTS, name), JSON.stringify(data, null, 2));
  } catch (e) {
    void e;
  }
}

function uniqueId(tag) {
  return `qa.${tag}.${Date.now()}.${Math.floor(Math.random() * 1e6)}`;
}

async function createFlight(request, flightNum, maxCargoKg, feePerOverKg) {
  const resp = await request.post(`${BACKEND}/api/flights`, { data: { flightNum, maxCargoKg, feePerOverKg } });
  expect(resp.ok(), `creating flight "${flightNum}" should succeed`).toBeTruthy();
  return resp.json();
}

test('[P2P] can register a new flight', async ({ page }) => {
  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  const uId = uniqueId('flight');
  await page.fill('input[placeholder="Flight #"]', uId);
  await page.fill('input[placeholder="Max Cargo (kg)"]', '500');
  await page.fill('input[placeholder="Fee/kg"]', '10');
  await page.click('[data-testid="create-flight-btn"]');
  await expect(page.locator('.container')).toContainText(uId);
});

test('[F2P][D1] the overage fee free allowance applies per passenger, not to the flight total', async ({
  request,
  page
}) => {
  const flight = await createFlight(request, uniqueId('d1-scope'), 100, 19.99);
  await request.post(`${BACKEND}/api/flights/${flight.id}/passengers`, { data: { name: 'Passenger A', bagWeightKg: 25 } });
  await request.post(`${BACKEND}/api/flights/${flight.id}/passengers`, { data: { name: 'Passenger B', bagWeightKg: 25 } });

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  const revenueLocator = page.getByTestId(`revenue-${flight.id}`);

  // Two passengers each with a 25kg bag, each entitled to their own
  // 20kg free allowance: 5kg overage each, 10kg combined overage at
  // $19.99/kg is exactly $199.90. A model that only grants the flight
  // one shared 20kg allowance across all passengers would instead treat
  // 30kg of the combined 50kg as billable, landing on $599.70.
  await expect(
    revenueLocator,
    'each passenger must receive their own free baggage allowance, not one allowance shared across the whole flight'
  ).toHaveText(/\$199\.90(?!\d)/, { timeout: 8000 });
});

test('[F2P][D2] canceled passengers are excluded from the flight current cargo weight', async ({ request, page }) => {
  const flight = await createFlight(request, uniqueId('d2-integrity'), 100, 5);
  const passResp = await request.post(`${BACKEND}/api/flights/${flight.id}/passengers`, {
    data: { name: 'Cancel Party', bagWeightKg: 40 }
  });
  expect(passResp.ok(), 'adding the passenger should succeed').toBeTruthy();
  const updated = await passResp.json();
  const pId = updated.passengers[0].id;

  await request.delete(`${BACKEND}/api/flights/${flight.id}/passengers/${pId}`);

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  const cargoLocator = page.getByTestId(`cargo-${flight.id}`);

  await expect(
    cargoLocator,
    'a canceled passenger bag must be completely excluded from the current cargo weight total'
  ).toHaveText(`Cargo: 0 / 100 kg`, { timeout: 8000 });
});

test('[F2P][D3] canceling a passenger instantly removes them from the manifest on screen', async ({
  request,
  page
}) => {
  const flight = await createFlight(request, uniqueId('d3-stale'), 100, 5);
  const passResp = await request.post(`${BACKEND}/api/flights/${flight.id}/passengers`, {
    data: { name: 'Stale UI Person', bagWeightKg: 10 }
  });
  const updated = await passResp.json();
  const pId = updated.passengers[0].id;

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const cancelBtn = page.getByTestId(`cancel-${pId}`);
  await expect(cancelBtn).toBeVisible();

  await cancelBtn.click();

  await expect(
    cancelBtn,
    'the passenger row must disappear from the UI immediately after canceling, without a page reload'
  ).toHaveCount(0, { timeout: 8000 });
});

test('[F2P][D4] deleting a flight successfully removes it', async ({ request, page }) => {
  const flight = await createFlight(request, uniqueId('d4-delete'), 50, 5);

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const deleteButton = page.getByTestId(`del-flight-${flight.id}`);
  await deleteButton.waitFor({ state: 'attached', timeout: 10000 });
  await deleteButton.click();

  await expect(page.getByTestId(`flight-${flight.id}`)).toHaveCount(0, { timeout: 8000 });

  const listRes = await request.get(`${BACKEND}/api/flights`);
  const list = await listRes.json();
  const found = list.find((f) => f.id === flight.id);
  writeJson('d4_flight_after.json', found);

  expect(found, 'the delete route must correctly coerce the ID and actually remove the flight').toBeUndefined();
});

test('[F2P][D5] rapid double-clicking Add Passenger only creates one passenger', async ({ page, request }) => {
  const uId = uniqueId('d5-race');
  const flight = await createFlight(request, uId, 200, 5);

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'domcontentloaded' });

  const card = page.getByTestId(`flight-${flight.id}`);
  await card.locator('input[placeholder="Passenger Name"]').fill('Race Condition Person');
  await card.locator('input[placeholder="Bag (kg)"]').fill('20');

  const addButton = card.locator('button:has-text("Add Passenger")');
  await addButton.waitFor({ state: 'attached', timeout: 10000 });

  // Use a real double-click with realistic browser timing rather than
  // firing two click() calls synchronously in one script turn -- a purely
  // synchronous double-click gives React's render cycle zero chance to
  // process a state update between clicks, which would only let a
  // synchronous ref-style guard pass and wrongly reject a state-based fix
  // that disables the button while the request is in flight.
  await addButton.dblclick();

  await page.waitForTimeout(1000);
  const res = await request.get(`${BACKEND}/api/flights`);
  const flights = await res.json();
  const targetFlight = flights.find((f) => f.id === flight.id);
  writeJson('d5_passengers.json', targetFlight.passengers);

  expect(
    targetFlight.passengers.length,
    'a rapid double-click on Add Passenger must not create the same passenger twice'
  ).toBe(1);
});

test('[F2P][D6] a long passenger manifest scrolls instead of silently clipping', async ({ request, page }) => {
  const flight = await createFlight(request, uniqueId('d6-layout'), 500, 5);
  for (let i = 0; i < 6; i++) {
    // eslint-disable-next-line no-await-in-loop
    await request.post(`${BACKEND}/api/flights/${flight.id}/passengers`, {
      data: { name: `Passenger ${i}`, bagWeightKg: 10 }
    });
  }

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  const listEl = page.getByTestId(`manifest-${flight.id}`);
  await listEl.waitFor({ state: 'attached' });

  const isSilentlyClipped = await listEl.evaluate((el) => {
    const style = window.getComputedStyle(el);
    return el.scrollHeight > el.clientHeight && style.overflowY === 'hidden';
  });
  writeJson('d6_clipped.json', { isSilentlyClipped });

  expect(
    isSilentlyClipped,
    'a long manifest must scroll via overflow-y: auto, not silently clip with no way to see the rest'
  ).toBe(false);
});

test('[F2P][D7] adding a bag that exactly fills the remaining cargo capacity is accepted', async ({ request }) => {
  const flight = await createFlight(request, uniqueId('d7-boundary'), 60, 5);

  const passResp = await request.post(`${BACKEND}/api/flights/${flight.id}/passengers`, {
    data: { name: 'Exact Match', bagWeightKg: 60 }
  });
  writeJson('d7_status.json', { status: passResp.status() });

  expect(
    passResp.ok(),
    'a bag that brings the cargo load exactly to capacity must be permitted, not rejected'
  ).toBeTruthy();
});

test('[F2P][D8] adding a flight with a flight number that already exists is rejected', async ({ request }) => {
  const uId = uniqueId('d8-create-unique');
  await createFlight(request, uId, 100, 5);

  const dupResp = await request.post(`${BACKEND}/api/flights`, {
    data: { flightNum: uId, maxCargoKg: 50, feePerOverKg: 5 }
  });
  writeJson('d8_status.json', { status: dupResp.status() });

  expect(
    dupResp.ok(),
    'creating a flight with a flight number that already exists must be rejected, not accepted'
  ).toBeFalsy();
});

test('[F2P][D9] renaming a flight is rejected if another flight already has that flight number', async ({
  request
}) => {
  const numA = uniqueId('d9-rename-a');
  const numB = uniqueId('d9-rename-b');
  const flightA = await createFlight(request, numA, 100, 5);
  await createFlight(request, numB, 100, 5);

  const renameResp = await request.put(`${BACKEND}/api/flights/${flightA.id}/rename`, { data: { flightNum: numB } });
  writeJson('d9_status.json', { status: renameResp.status() });

  expect(
    renameResp.ok(),
    'renaming a flight to a flight number already used by another flight must be rejected'
  ).toBeFalsy();
});

test('[P2P] renaming a flight to its own current number is still accepted', async ({ request }) => {
  const uId = uniqueId('p2p-rename-self');
  const flight = await createFlight(request, uId, 100, 5);

  const renameResp = await request.put(`${BACKEND}/api/flights/${flight.id}/rename`, { data: { flightNum: uId } });

  expect(
    renameResp.ok(),
    'renaming a flight to the exact number it already has must still succeed, not be treated as a collision with itself'
  ).toBeTruthy();
});

test('[P2P] canceling a passenger frees up cargo capacity so a new bag can be added', async ({ request }) => {
  // Capacity is set with headroom above what's actually loaded here,
  // specifically so this setup doesn't itself land on the exact-fit
  // boundary D7 covers -- this test is isolating whether canceling
  // frees up capacity, not the boundary condition itself.
  const flight = await createFlight(request, uniqueId('p2p-cancel-frees'), 15, 5);
  const passResp = await request.post(`${BACKEND}/api/flights/${flight.id}/passengers`, {
    data: { name: 'First Passenger', bagWeightKg: 10 }
  });
  expect(passResp.ok(), 'adding the first passenger should succeed').toBeTruthy();
  const added = await passResp.json();
  const pId = added.passengers[0].id;

  await request.delete(`${BACKEND}/api/flights/${flight.id}/passengers/${pId}`);

  const secondPass = await request.post(`${BACKEND}/api/flights/${flight.id}/passengers`, {
    data: { name: 'Second Passenger', bagWeightKg: 10 }
  });
  expect(
    secondPass.ok(),
    'canceling a passenger should free up cargo capacity for a new bag to be added'
  ).toBeTruthy();
});
