/* eslint-disable */
/**
 * WEB-TEAMS-JOIN-1 end-to-end check: joining a team competition from an invite
 * link and from the competition page.
 *
 * Not part of `npm test`. Build and run it exactly like teams-portal.e2e.cjs
 * (placeholder NEXT_PUBLIC_FIREBASE_* values, NEXT_PUBLIC_TEAMS_ENABLED=true):
 *
 *   npx next start -p 3418
 *   PLAYWRIGHT_CORE=<path to playwright-core> BASE_URL=http://localhost:3418 \
 *     SHOT_DIR=<dir> node e2e/teams-join.e2e.cjs
 *
 * For a build with the flag off, add TEAMS_FLAG=off.
 *
 * Sign-in, callables and the Firestore listen channel are all answered here
 * with sample data. No engine, no account and no real request.
 */
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");

const BASE = process.env.BASE_URL || "http://localhost:3418";
const SHOT_DIR = process.env.SHOT_DIR || path.join(process.cwd(), "e2e-shots");
const FLAG_ON = process.env.TEAMS_FLAG !== "off";
const VIEWPORTS = { 1440: { width: 1440, height: 900 }, 390: { width: 390, height: 844 } };
const UID = "player1";
const CID = "comp1";
const CODE = "K7M4PQX2";
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const DOCS = "projects/ileadit-app/databases/(default)/documents";

const results = [];
function check(label, ok, extra = "") {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${extra ? "  (" + extra + ")" : ""}`);
}

const cors = {
  "access-control-allow-origin": BASE,
  "access-control-allow-credentials": "true",
  "access-control-allow-headers": "*, authorization, content-type",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-expose-headers": "x-http-session-id",
};
const json = (route, body, status = 200) =>
  route.fulfill({ status, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify(body) });

function fakeToken() {
  const now = Math.floor(Date.now() / 1000);
  const part = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${part({ alg: "RS256" })}.${part({
    sub: UID, user_id: UID, iat: now, exp: now + 3600, auth_time: now,
    firebase: { sign_in_provider: "password" },
  })}.x`;
}

const toValue = (v) =>
  Array.isArray(v) ? { arrayValue: { values: v.map(toValue) } }
  : typeof v === "number" ? { integerValue: String(v) }
  : typeof v === "object" ? { mapValue: { fields: toFields(v) } }
  : { stringValue: v };
const toFields = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, toValue(v)]));

const LONG = "W".repeat(30);
/** As `previewInvite` returns them. */
const TEAMS = [
  { id: "t1", name: "Sales", colour: "#1F7A46", members: 9, full: false },
  { id: "t2", name: "Operations", colour: "#F8A92F", members: 6, full: false },
  { id: "t3", name: "Finance", colour: "#D14451", members: 10, full: true },
  { id: "t4", name: LONG, colour: "#192F5F", members: 5, full: false },
];
const PREVIEW = {
  available: true, competitionId: CID, competitionName: "Spring Sprint", description: null,
  startDate: "2099-06-01", endDate: "2099-06-14", durationDays: 14, status: "scheduled",
  dayNumber: null, playerCount: 30, teams: TEAMS,
};
const COMPETITION = {
  name: "Spring Sprint", creatorId: "someone-else", status: "scheduled", timeZone: "Europe/London",
  startDate: "2099-06-01", endDate: "2099-06-14", durationDays: 14, playerCount: 30,
  teams: TEAMS.map(({ id, name, colour }) => ({ id, name, colour })),
  teamSizes: { t1: 9, t2: 6, t3: 10, t4: 5 }, teamRules: { minSize: 3, maxSize: 10 },
};

/** The least of Firestore's streaming protocol that a page of listeners needs. */
async function mockFirestore(page, doc) {
  let next = 1;
  let queue = [];
  let waiting = null;
  const chunk = (value) => {
    const text = JSON.stringify(value);
    return `${Buffer.byteLength(text)}\n${text}`;
  };
  const flush = () => {
    if (!waiting || queue.length === 0) return;
    const route = waiting;
    waiting = null;
    const body = chunk(queue.map((message) => [next++, [message]]));
    queue = [];
    void route.fulfill({ status: 200, headers: { ...cors, "content-type": "text/plain" }, body }).catch(() => {});
  };
  const handle = (body) => {
    for (const [key, value] of new URLSearchParams(body)) {
      if (!/^req\d+___data__$/.test(key)) continue;
      const target = JSON.parse(value).addTarget;
      if (!target) continue;
      const ids = [target.targetId];
      const wanted = target.documents?.documents?.[0];
      const readTime = new Date().toISOString();
      if (wanted === `${DOCS}/competitions/${CID}`) {
        queue.push(
          { targetChange: { targetChangeType: "ADD", targetIds: ids } },
          { documentChange: { document: { name: wanted, fields: toFields(doc), createTime: readTime, updateTime: readTime }, targetIds: ids } },
          { targetChange: { targetChangeType: "CURRENT", targetIds: ids, resumeToken: "AA==", readTime } },
          { targetChange: { targetChangeType: "NO_CHANGE", resumeToken: "AA==", readTime } },
        );
      } else {
        queue.push({ targetChange: { targetChangeType: "REMOVE", targetIds: ids, cause: { code: 7, message: "denied" } } });
      }
    }
  };
  await page.route("**/google.firestore.v1.Firestore/**", async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const url = new URL(request.url());
    if (url.searchParams.get("TYPE") === "terminate") return route.fulfill({ status: 200, headers: cors, body: "" });
    if (request.method() === "GET") {
      waiting = route;
      return flush();
    }
    handle(request.postData() || "");
    const opening = !url.searchParams.get("SID");
    await route.fulfill({
      status: 200,
      headers: { ...cors, "content-type": "text/plain", "x-http-session-id": "session1" },
      body: opening ? chunk([[0, ["c", "sid1", "", 8, 12, 30000]]]) : chunk([1, next - 1, 0]),
    });
    flush();
  });
}

async function open(browser, width, { preview = PREVIEW, refuse, userAgent } = {}) {
  const context = await browser.newContext({
    viewport: VIEWPORTS[width],
    ...(userAgent ? { userAgent } : {}),
  });
  const page = await context.newPage();
  const calls = [];
  const csp = [];
  page.on("console", (m) => {
    if (/content security policy/i.test(m.text())) csp.push(m.text());
  });
  await page.route(/identitytoolkit|securetoken/, (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const url = route.request().url();
    const token = fakeToken();
    if (url.includes("securetoken")) {
      return json(route, { id_token: token, access_token: token, refresh_token: "r", expires_in: "3600", user_id: UID });
    }
    if (url.includes("accounts:lookup")) {
      return json(route, { users: [{ localId: UID, email: "player@example.com", emailVerified: true, providerUserInfo: [] }] });
    }
    return json(route, { localId: UID, email: "player@example.com", idToken: token, refreshToken: "r", expiresIn: "3600" });
  });
  await page.route("**/europe-west2-ileadit-app.cloudfunctions.net/**", (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const name = new URL(route.request().url()).pathname.slice(1);
    const data = JSON.parse(route.request().postData()).data;
    calls.push({ name, data });
    const refusal = refuse?.(name, data);
    if (refusal) return json(route, { error: { message: "engine text", ...refusal } }, 400);
    if (name === "previewInvite") return json(route, { result: preview });
    if (name === "acceptInvite" || name === "joinCompetition") {
      // A late joiner has no team, so the engine names none.
      const teamId = preview.teamJoinsClosed ? undefined : (data.teamId ?? preview.teamId);
      const dayNumber = preview.teamJoinsClosed ? preview.dayNumber : null;
      return json(route, { result: { competitionId: CID, dayNumber, teamId } });
    }
    return json(route, { result: {} });
  });
  await mockFirestore(page, COMPETITION);
  return { context, page, calls, csp };
}

async function signIn(page, to) {
  await page.goto(`${BASE}/login?redirect=${encodeURIComponent(to)}`, { waitUntil: "networkidle" });
  await page.getByLabel(/email/i).first().fill("player@example.com");
  await page.locator('input[type="password"]').fill("sample-password");
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(`**${to}`, { timeout: 20000 });
}

async function layout(page, tag, csp) {
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  check(`${tag}: no sideways scroll`, width <= page.viewportSize().width, `${width}px`);
  check(`${tag}: no CSP violations`, csp.length === 0, csp[0] || "");
}
/** The sticky header would sit over a tall shot, so it scrolls away for these. */
async function shoot(page, target, name) {
  await page.addStyleTag({ content: "header { position: static !important; }" });
  await target.screenshot({ path: path.join(SHOT_DIR, `${name}.png`), ...(target === page ? { fullPage: true } : {}) });
}
const called = (calls, name) => calls.filter((c) => c.name === name).map((c) => c.data);

const refusal = (reason) => ({
  status: ["team-full", "competition_full", "rate-limited"].includes(reason) ? "RESOURCE_EXHAUSTED" : "FAILED_PRECONDITION",
  message: "competition is not open for joining",
  details: { reason },
});
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const button = (page, name) => page.getByRole("button", { name });
const card = (page) => page.locator("main").first();

async function choose(page, name) {
  await page.getByRole("radio", { name }).check();
  await button(page, /^Continue with/).click();
}

async function inviteWithTeam(browser, width) {
  const tag = `invite-with-team@${width}`;
  const { context, page, calls, csp } = await open(browser, width, { preview: { ...PREVIEW, teamId: "t1" } });
  await signIn(page, `/invite/${CODE}`);
  await page.getByRole("heading", { name: "You're joining Sales" }).waitFor();
  check(`${tag}: names the team and offers no choice`, (await page.getByRole("radio").count()) === 0);
  await layout(page, tag, csp);
  await shoot(page, card(page), `invite-with-team-${width}`);
  await button(page, "Join Sales").click();
  await page.getByText("You're on Sales.").waitFor();
  check(`${tag}: joins with the code alone`, same(called(calls, "acceptInvite"), [{ code: CODE }]));
  await context.close();
}

async function invitePicker(browser, width) {
  const tag = `invite-picker@${width}`;
  const { context, page, calls, csp } = await open(browser, width);
  await signIn(page, `/invite/${CODE}`);
  await page.getByRole("heading", { name: "Pick your team" }).waitFor();
  check(`${tag}: nothing can be sent before a choice`, await button(page, "Choose a team").isDisabled());
  check(`${tag}: a full team cannot be picked`, await page.getByRole("radio", { name: /Finance/ }).isDisabled());
  await page.getByRole("radio", { name: new RegExp(LONG) }).check();
  await layout(page, `${tag} long name`, csp);
  await page.getByRole("radio", { name: /Operations/ }).check();
  const box = await page.locator("label", { hasText: "Operations" }).boundingBox();
  check(`${tag}: rows are big enough to tap`, box.height >= 44, `${Math.round(box.height)}px`);
  await layout(page, tag, csp);
  await shoot(page, card(page), `invite-picker-${width}`);
  await button(page, "Continue with Operations").click();
  const heading = page.getByRole("heading", { name: "You're joining Operations" });
  await heading.waitFor();
  check(`${tag}: focus moves to the confirm step`, await heading.evaluate((h) => h === document.activeElement));
  check(`${tag}: nothing is sent before the confirmation`, called(calls, "acceptInvite").length === 0);
  await layout(page, `${tag} confirm`, csp);
  await shoot(page, card(page), `invite-confirm-${width}`);
  await button(page, "Yes, join Operations").click();
  await page.getByText("You're on Operations.").waitFor();
  check(`${tag}: sends the chosen team`, same(called(calls, "acceptInvite"), [{ code: CODE, teamId: "t2" }]));
  await shoot(page, card(page), `invite-joined-${width}`);
  await context.close();
}

async function fullTeam(browser, width) {
  const tag = `team-full@${width}`;
  const link = await open(browser, width, { preview: { ...PREVIEW, teamId: "t3" } });
  await signIn(link.page, `/invite/${CODE}`);
  await link.page.getByText(/^This team is full\. Ask whoever sent the link/).waitFor();
  check(`${tag}: a full team's link offers no join`, (await button(link.page, /^Join/).count()) === 0);
  await layout(link.page, `${tag} link`, link.csp);
  await shoot(link.page, card(link.page), `team-full-link-${width}`);
  await link.context.close();

  const { context, page, csp } = await open(browser, width, {
    refuse: (name) => (name === "acceptInvite" ? refusal("team-full") : null),
  });
  await signIn(page, `/invite/${CODE}`);
  await choose(page, /Sales/);
  await button(page, "Yes, join Sales").click();
  await page.getByText("That team is full. Choose another team.").waitFor();
  check(`${tag}: filled up meanwhile, back to the list with it disabled`,
    (await page.getByRole("radio", { name: /Sales/ }).isDisabled()) &&
      (await page.getByRole("radio", { name: /Operations/ }).isEnabled()));
  await layout(page, tag, csp);
  await shoot(page, card(page), `team-full-${width}`);
  await context.close();
}

async function joinsClosed(browser, width) {
  const tag = `joins-closed@${width}`;
  const { context, page, csp } = await open(browser, width, {
    refuse: (name) => (name === "acceptInvite" ? refusal("team-joins-closed") : null),
  });
  await signIn(page, `/invite/${CODE}`);
  await choose(page, /Sales/);
  await button(page, "Yes, join Sales").click();
  await page.getByText(/^Teams are locked, so nobody else can join\./).waitFor();
  check(`${tag}: no join controls are left`,
    (await page.getByRole("radio").count()) === 0 && (await button(page, /join/i).count()) === 0);
  await layout(page, tag, csp);
  await shoot(page, card(page), `joins-closed-${width}`);
  await context.close();
}

async function portalJoin(browser, width) {
  const tag = `portal-join@${width}`;
  const { context, page, calls, csp } = await open(browser, width);
  await signIn(page, `/competitions/${CID}`);
  await page.getByRole("heading", { name: "Pick your team" }).waitFor();
  check(`${tag}: works out the full team from its size`, await page.getByRole("radio", { name: /Finance/ }).isDisabled());
  await page.getByRole("radio", { name: /Operations/ }).check();
  await layout(page, tag, csp);
  await shoot(page, page, `portal-join-${width}`);
  await button(page, "Continue with Operations").click();
  await button(page, "Yes, join Operations").click();
  await page.getByRole("heading", { name: "You're joining Operations" }).waitFor({ state: "detached" });
  check(`${tag}: sends the chosen team`,
    same(called(calls, "joinCompetition"), [{ competitionId: CID, teamId: "t2" }]));
  await context.close();
}

/** Real key presses: jsdom does not move through a radio group, so only a browser can show this. */
async function arrowKeys(browser, width) {
  const tag = `arrow-keys@${width}`;
  const { context, page, calls, csp } = await open(browser, width);
  await signIn(page, `/invite/${CODE}`);
  await page.getByRole("radio", { name: /Sales/ }).focus();
  await page.keyboard.press("Space");
  const seen = [];
  for (const key of ["ArrowDown", "ArrowDown", "ArrowDown", "ArrowUp", "ArrowUp"]) {
    await page.keyboard.press(key);
    seen.push(await page.evaluate(() => {
      const el = document.activeElement;
      return `${el.value}${el.checked ? "" : " (not checked)"}`;
    }));
  }
  check(`${tag}: move the choice, wrap round and skip the full team`,
    same(seen, ["t2", "t4", "t1", "t4", "t2"]), seen.join(" "));
  check(`${tag}: the button follows the choice`, await button(page, "Continue with Operations").isEnabled());
  check(`${tag}: nothing is sent`, called(calls, "acceptInvite").length === 0);
  await layout(page, tag, csp);
  await context.close();
}

async function doubleClicks(browser, width) {
  for (const [name, preview] of [
    ["Join Sales", { ...PREVIEW, teamId: "t1" }],
    ["Yes, join Sales", PREVIEW],
  ]) {
    const { context, page, calls } = await open(browser, width, { preview });
    await signIn(page, `/invite/${CODE}`);
    if (!preview.teamId) await choose(page, /Sales/);
    await button(page, name).dblclick();
    await page.getByText("You're on Sales.").waitFor();
    check(`double-click@${width}: "${name}" makes one call`, called(calls, "acceptInvite").length === 1);
    await context.close();
  }
}

async function limits(browser, width) {
  for (const [reason, words] of [
    ["competition_full", /^This competition is full/],
    ["rate-limited", /^You've tried too many times/],
  ]) {
    const tag = `${reason}@${width}`;
    const { context, page, csp } = await open(browser, width, {
      refuse: (name) => (name === "acceptInvite" ? refusal(reason) : null),
    });
    await signIn(page, `/invite/${CODE}`);
    await choose(page, /Sales/);
    await button(page, "Yes, join Sales").click();
    await page.getByText(words).waitFor();
    check(`${tag}: does not call the invite dead`, (await page.getByText(/invite isn't available/).count()) === 0);
    await layout(page, tag, csp);
    await shoot(page, card(page), `${reason}-${width}`);
    await context.close();
  }
}

async function shopWithTeam(browser, width) {
  const tag = `shop-with-team@${width}`;
  const { context, page, calls, csp } = await open(browser, width, {
    preview: {
      ...PREVIEW, teamId: "t1", inviteCode: CODE,
      shop: {
        code: "BEAN26", shopName: "Bean Shop", roundNumber: 1, roundCount: 4,
        startDay: "2099-06-01", endDay: "2099-06-14", status: "scheduled",
      },
    },
  });
  await signIn(page, "/invite/BEAN26");
  await page.getByRole("heading", { name: "You're joining Sales" }).waitFor();
  await layout(page, tag, csp);
  await button(page, "Join Sales").click();
  await page.getByText("You're on Sales.").waitFor();
  check(`${tag}: joins with the round's own code`, same(called(calls, "acceptInvite"), [{ code: CODE }]));
  await context.close();
}

async function signedOut(browser, width) {
  for (const [name, preview, words] of [
    ["team", { ...PREVIEW, teamId: "t1" }, /You're joining Sales/],
    ["pick", PREVIEW, /You'll pick your team when you join/],
  ]) {
    const tag = `signed-out-${name}@${width}`;
    const { context, page, calls, csp } = await open(browser, width, {
      preview, userAgent: width === 390 ? IPHONE : undefined,
    });
    await page.goto(`${BASE}/invite/${CODE}`);
    const note = page.getByTestId("invite-team-note");
    await note.waitFor();
    check(`${tag}: only shows the team`,
      words.test(await note.innerText()) && (await page.getByRole("radio").count()) === 0 &&
        called(calls, "acceptInvite").length === 0);
    await page.waitForTimeout(500); // The QR code draws after the first paint.
    await layout(page, tag, csp);
    await shoot(page, page, `signed-out-${name}-${width}`);
    await context.close();
  }
}

/** What the engine sends after day 1: `teamJoinsClosed`, with no `teams` and no `teamId`. */
const { teams: _teams, ...NO_TEAMS } = PREVIEW;
const LATE_PREVIEW = { ...NO_TEAMS, status: "active", dayNumber: 3, teamJoinsClosed: true };

/** After day 1 an invite still works, but the player joins with no team. */
async function lateInvite(browser, width) {
  const tag = `late-invite@${width}`;
  const note = "Teams are locked now, so you'll play for yourself in this competition.";
  const preview = LATE_PREVIEW;
  const { context, page, calls, csp } = await open(browser, width, { preview });
  await signIn(page, `/invite/${CODE}`);
  await page.getByText(note).waitFor();
  check(`${tag}: no picker and no team name`,
    (await page.getByRole("radio").count()) === 0 && (await page.getByText(/Sales|Pick your team/).count()) === 0);
  await layout(page, tag, csp);
  await shoot(page, card(page), `late-invite-${width}`);
  await button(page, "Join competition").click();
  await page.getByText(/good luck out there/).waitFor();
  check(`${tag}: sends no team`, same(called(calls, "acceptInvite"), [{ code: CODE }]));
  check(`${tag}: claims no team`, (await page.getByText(/You're on/).count()) === 0);
  await context.close();

  const out = await open(browser, width, { preview, userAgent: width === 390 ? IPHONE : undefined });
  await out.page.goto(`${BASE}/invite/${CODE}`);
  await out.page.getByTestId("invite-team-note").waitFor();
  check(`${tag} signed out: the same note, and no day 1 deadline`,
    (await out.page.getByTestId("invite-team-note").innerText()) === note &&
      (await out.page.getByText(/Join before the end of day 1/).count()) === 0);
  await out.page.waitForTimeout(500); // The QR code draws after the first paint.
  await layout(out.page, `${tag} signed out`, out.csp);
  await shoot(out.page, out.page, `late-invite-signed-out-${width}`);
  await out.context.close();
}

async function flagOff(browser) {
  const invite = await open(browser, 390, { preview: { ...PREVIEW, teamId: "t1" } });
  await signIn(invite.page, `/invite/${CODE}`);
  await button(invite.page, "Join competition").waitFor();
  check("flag off: the invite page shows no team", (await invite.page.getByText(/Sales|Pick your team/).count()) === 0);
  await button(invite.page, "Join competition").click();
  await invite.page.getByText(/good luck out there/).waitFor();
  check("flag off: the invite sends the code alone", same(called(invite.calls, "acceptInvite"), [{ code: CODE }]));
  await invite.context.close();

  const out = await open(browser, 390, { preview: { ...PREVIEW, teamId: "t1" }, userAgent: IPHONE });
  await out.page.goto(`${BASE}/invite/${CODE}`);
  await out.page.getByText(/You can join on any day/).waitFor();
  check("flag off: signed out shows no team", (await out.page.getByTestId("invite-team-note").count()) === 0);
  await out.context.close();

  const late = await open(browser, 390, { preview: LATE_PREVIEW });
  await signIn(late.page, `/invite/${CODE}`);
  await button(late.page, "Join competition").waitFor();
  check("flag off: a late invite says nothing about teams", (await late.page.getByText(/Teams are locked/).count()) === 0);
  await late.context.close();

  const portal = await open(browser, 390);
  await signIn(portal.page, `/competitions/${CID}`);
  await button(portal.page, "Join competition").click();
  await button(portal.page, /Join competition|Joining/).waitFor({ state: "detached" });
  check("flag off: the competition page sends no team", same(called(portal.calls, "joinCompetition"), [{ competitionId: CID }]));
  await portal.context.close();
}

(async () => {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const browser = await chromium.launch();
  try {
    if (FLAG_ON) {
      for (const width of [1440, 390]) {
        await inviteWithTeam(browser, width);
        await invitePicker(browser, width);
        await fullTeam(browser, width);
        await joinsClosed(browser, width);
        await portalJoin(browser, width);
        await arrowKeys(browser, width);
        await doubleClicks(browser, width);
        await limits(browser, width);
        await shopWithTeam(browser, width);
        await signedOut(browser, width);
        await lateInvite(browser, width);
      }
    } else {
      await flagOff(browser);
    }
  } finally {
    await browser.close();
  }
  const failed = results.filter((ok) => !ok).length;
  console.log(`${results.length - failed} of ${results.length} checks passed`);
  process.exit(failed ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
