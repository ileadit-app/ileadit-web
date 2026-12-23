/* eslint-disable */
/**
 * WEB-TEAMS-PORTAL-1 end-to-end check: create a competition with teams, then
 * the organiser's team links.
 *
 * Not part of `npm test`. Run against a production build made with placeholder
 * NEXT_PUBLIC_FIREBASE_* values (project ileadit-app, so the shipped CSP allows
 * the hosts) and NEXT_PUBLIC_TEAMS_ENABLED=true:
 *
 *   npx next start -p 3418
 *   PLAYWRIGHT_CORE=<path to playwright-core> BASE_URL=http://localhost:3418 \
 *     SHOT_DIR=<dir> node e2e/teams-portal.e2e.cjs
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
const UID = "organiser1";
const CID = "comp1";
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
    sub: UID, user_id: UID, admin: true, iat: now, exp: now + 3600, auth_time: now,
    firebase: { sign_in_provider: "password" },
  })}.x`;
}

const toValue = (v) =>
  Array.isArray(v) ? { arrayValue: { values: v.map(toValue) } }
  : typeof v === "number" ? { integerValue: String(v) }
  : typeof v === "object" ? { mapValue: { fields: toFields(v) } }
  : { stringValue: v };
const toFields = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, toValue(v)]));

const TEAMS = [
  { id: "t1", name: "Sales", colour: "#1F7A46" },
  { id: "t2", name: "Operations", colour: "#F8A92F" },
  { id: "t3", name: "W".repeat(30), colour: "#D14451" },
];
const competitionDoc = (change = {}) => ({
  name: "Spring Sprint", creatorId: UID, status: "scheduled", timeZone: "Europe/London",
  startDate: "2099-06-01", endDate: "2099-06-14", durationDays: 14, playerCount: 20,
  teams: TEAMS, teamSizes: { t1: 10, t2: 6, t3: 4 }, teamRules: { minSize: 5, maxSize: 10, warnBelow: 5 },
  ...change,
});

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

async function open(browser, width, { doc = competitionDoc(), invites = [], refuse } = {}) {
  const context = await browser.newContext({
    viewport: VIEWPORTS[width],
    permissions: ["clipboard-read", "clipboard-write"],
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
      return json(route, { users: [{ localId: UID, email: "organiser@example.com", emailVerified: true, providerUserInfo: [] }] });
    }
    return json(route, { localId: UID, email: "organiser@example.com", idToken: token, refreshToken: "r", expiresIn: "3600" });
  });
  await page.route("**/europe-west2-ileadit-app.cloudfunctions.net/**", (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const name = new URL(route.request().url()).pathname.slice(1);
    const data = JSON.parse(route.request().postData()).data;
    calls.push({ name, data });
    const refusal = refuse?.(name, data);
    if (refusal) return json(route, { error: { message: "engine text", ...refusal } }, 400);
    if (name === "createCompetition") return json(route, { result: { competitionId: CID } });
    if (name === "listInvites") return json(route, { result: { invites } });
    if (name === "createInvite") {
      const invite = makeInvite("NEWT2222", data.teamId, data.label);
      invites.unshift(invite);
      return json(route, { result: { code: invite.code, displayCode: invite.displayCode, url: invite.url } });
    }
    return json(route, { result: {} });
  });
  await mockFirestore(page, doc);
  return { context, page, calls, csp };
}

const makeInvite = (code, teamId, label = null) => ({
  code, teamId, label, displayCode: `${code.slice(0, 4)}-${code.slice(4)}`,
  url: `https://ileadit.co.uk/invite/${code}`, createdAt: "2026-12-22T10:00:00.000Z",
  expiresAt: null, maxUses: null, useCount: 0, status: "active",
});

async function signIn(page, to) {
  await page.goto(`${BASE}/login?redirect=${encodeURIComponent(to)}`, { waitUntil: "networkidle" });
  await page.getByLabel(/email/i).first().fill("organiser@example.com");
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

/** The dot's 1px border has to reach 3:1 against the white card, whatever the team colour. */
async function dotBorders(tag, dots) {
  const borders = await dots.evaluateAll((all) =>
    all.map((dot) => {
      const canvas = document.createElement("canvas").getContext("2d");
      const { borderTopColor, borderTopWidth } = getComputedStyle(dot);
      canvas.fillStyle = borderTopColor;
      canvas.fillRect(0, 0, 1, 1);
      const [r, g, b] = [...canvas.getImageData(0, 0, 1, 1).data].map((v) =>
        v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
      return { width: borderTopWidth, ratio: 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05) };
    }));
  check(`${tag}: every colour dot has a 1px border of at least 3:1 on white`,
    borders.length > 0 && borders.every((b) => b.width === "1px" && b.ratio >= 3),
    `${borders.length} dots, lowest ${Math.min(...borders.map((b) => b.ratio)).toFixed(2)}:1`);
}

async function fillBasics(page) {
  await page.getByLabel(/competition name/i).fill("Spring Sprint");
  await page.getByLabel(/^starts/i).fill("2099-06-01T09:00");
}

async function fillTeams(page) {
  await page.getByRole("radio", { name: "Teams" }).check();
  await fillBasics(page);
  await page.getByLabel(/^Team 1 name/).fill("Sales");
}

/** The engine refuses a team competition that has a sponsor or isn't invite only. */
async function teamRules(page, tag) {
  const format = (name) => page.getByRole("radio", { name }).check();
  const inviteOnly = page.getByRole("checkbox", { name: /Invite only/ });
  const sponsor = page.getByLabel(/^Sponsor name/);
  await sponsor.fill("Acme Ltd");
  await format("Teams");
  check(`${tag}: Teams ticks and locks invite only, and says why`,
    (await inviteOnly.isChecked()) && (await inviteOnly.isDisabled()) &&
    (await page.getByText(/^Team competitions are invite only\./).isVisible()));
  check(`${tag}: Teams removes the sponsor field, and says why`,
    (await sponsor.count()) === 0 &&
    (await page.getByText("Team competitions can't have a sponsor.").isVisible()));
  await format("Individual");
  check(`${tag}: Individual brings both choices back`,
    !(await inviteOnly.isChecked()) && (await inviteOnly.isEnabled()) && (await sponsor.inputValue()) === "Acme Ltd");
}

async function createWithTeams(browser, width) {
  const tag = `create@${width}`;
  const { context, page, calls, csp } = await open(browser, width);
  await signIn(page, "/competitions/new");
  await teamRules(page, tag);
  await fillTeams(page);
  const smallest = page.getByLabel(/^Smallest team/);
  const biggest = page.getByLabel(/^Biggest team/);
  check(`${tag}: team sizes start at 5 and 10`,
    (await smallest.inputValue()) === "5" && (await biggest.inputValue()) === "10" &&
    (await page.getByText("Teams are 5 to 10 players").isVisible()));
  await page.getByLabel(/^Team 2 name/).fill("sales");
  await page.getByRole("button", { name: "Create competition" }).click();
  check(`${tag}: a duplicate name stops the form`,
    (await page.getByText(/already has this name/).isVisible()) && called(calls, "createCompetition").length === 0);
  await page.getByLabel(/^Team 2 name/).fill("Operations");
  await smallest.fill("11");
  await page.getByRole("button", { name: "Create competition" }).click();
  check(`${tag}: a smallest team above the biggest stops the form`,
    (await page.getByText("The biggest team can't be smaller than the smallest team.").isVisible()) &&
    called(calls, "createCompetition").length === 0);
  await smallest.fill("2");
  await page.getByRole("button", { name: "Create competition" }).click();
  check(`${tag}: a size under 3 stops the form`,
    (await page.getByText("Enter a whole number from 3 to 50.").isVisible()) &&
    called(calls, "createCompetition").length === 0);
  await smallest.fill("5");
  await page.getByRole("button", { name: "Add a team" }).click();
  await page.keyboard.type("Design"); // Focus lands on the new name field.
  const third = page.getByRole("listitem").filter({ has: page.getByLabel(/^Team 3 name/) });
  await third.locator("label", { has: page.getByRole("radio", { name: "Navy" }) }).click();
  await dotBorders(tag, page.locator('input[type="radio"].peer + span'));
  await layout(page, tag, csp);
  await shoot(page, page, `create-step-page-${width}`);
  await shoot(page, page.locator("fieldset").filter({ hasText: "Teams (3 of 20)" }).first(), `create-step-${width}`);
  await shoot(page, page.getByRole("group", { name: "Team size" }), `team-size-${width}`);
  await smallest.fill("4");
  await biggest.fill("12");
  await page.getByRole("button", { name: "Create competition" }).click();
  await page.waitForURL(`**/competitions/${CID}`);
  const sent = called(calls, "createCompetition")[0];
  check(`${tag}: sends the teams in order`, JSON.stringify(sent.teams) === JSON.stringify([
    { name: "Sales", colour: "#1F7A46" }, { name: "Operations", colour: "#F8A92F" }, { name: "Design", colour: "#192F5F" },
  ]));
  check(`${tag}: sends the sizes as numbers, invite only and no sponsor`,
    sent.minTeamSize === 4 && sent.maxTeamSize === 12 && sent.inviteOnly === true && !("sponsorName" in sent),
    JSON.stringify([sent.minTeamSize, sent.maxTeamSize, sent.inviteOnly]));
  await page.getByRole("heading", { name: "Teams", exact: true }).waitFor();
  check(`${tag}: opens the team links next`, true);
  await context.close();
}

async function teamLinks(browser, width) {
  const tag = `links@${width}`;
  const { context, page, calls, csp } = await open(browser, width, { invites: [makeInvite("SALE2222", "t1", "Sales")] });
  await signIn(page, `/competitions/${CID}`);
  const row = (id) => page.getByTestId(`team-${id}`);
  await row("t1").getByText("ileadit.co.uk/invite/SALE2222").waitFor();
  check(`${tag}: finds the existing link and shows the count`, await row("t1").getByText("10 joined").isVisible());
  check(`${tag}: shows the limits, and only the team of 10 as full`,
    (await page.getByText("Teams of 5 to 10", { exact: true }).isVisible()) &&
    (await row("t1").getByText("Full", { exact: true }).isVisible()) &&
    (await page.getByText("Full", { exact: true }).count()) === 1);
  check(`${tag}: no small-team note before day 1 is over`, (await page.getByText(/Team under/).count()) === 0);
  await dotBorders(tag, page.locator('[data-testid^="team-"] span[style*="background-color"]'));
  check(`${tag}: shows the balance hint`, await page.getByText("Teams differ in size by more than 2").isVisible());
  await row("t2").getByRole("button", { name: /Create invite link/ }).dblclick();
  await row("t2").getByText("ileadit.co.uk/invite/NEWT2222").waitFor();
  check(`${tag}: creates one link, for that team`,
    JSON.stringify(called(calls, "createInvite")) === JSON.stringify([{ competitionId: CID, label: "Operations", teamId: "t2" }]),
    JSON.stringify(called(calls, "createInvite")));
  check(`${tag}: looks up no invite one by one`, called(calls, "previewInvite").length === 0);
  await row("t2").getByRole("button", { name: /Copy link/ }).click();
  check(`${tag}: copies the full link`,
    (await page.evaluate(() => navigator.clipboard.readText())) === "https://ileadit.co.uk/invite/NEWT2222");
  await row("t1").getByRole("button", { name: /Show QR code/ }).click();
  const qr = row("t1").getByAltText("QR code for Sales, invite SALE-2222");
  await qr.waitFor();
  check(`${tag}: draws the QR code`, (await qr.evaluate((i) => i.naturalWidth)) > 0);
  await page.waitForTimeout(2200); // "Copied!" goes back to "Copy link".
  await layout(page, tag, csp);
  await shoot(page, page.locator('section[aria-labelledby="teams-panel-heading"]'), `team-panel-${width}`);
  await shoot(page, page, `team-panel-page-${width}`);
  await context.close();
}

async function refusedSizes(browser) {
  const { context, page } = await open(browser, 390, {
    refuse: (name) =>
      name === "createCompetition" ? { status: "INVALID_ARGUMENT", details: { reason: "bad-team-size" } } : null,
  });
  await signIn(page, "/competitions/new");
  await fillTeams(page);
  await page.getByLabel(/^Team 2 name/).fill("Operations");
  await page.getByRole("button", { name: "Create competition" }).click();
  await page.getByText(/^Check the team sizes:/).waitFor();
  check("bad-size@390: says what to change, in plain words",
    (await page.getByText(/engine text|bad-team-size/).count()) === 0);
  check("bad-size@390: marks both size fields",
    (await page.locator('input[type="number"][aria-invalid="true"]').count()) === 2);
  await context.close();
}

async function refusedLink(browser) {
  const { context, page } = await open(browser, 390, {
    refuse: (name) => (name === "createInvite" ? { status: "RESOURCE_EXHAUSTED" } : null),
  });
  await signIn(page, `/competitions/${CID}`);
  const row = page.getByTestId("team-t1");
  await row.getByRole("button", { name: /Create invite link/ }).click();
  await row.getByRole("alert").waitFor();
  check("limit@390: shows the 20-link limit on the row", /20 active links/.test(await row.getByRole("alert").innerText()));
  await context.close();
}

async function closedByEngine(browser) {
  const { context, page } = await open(browser, 390, {
    refuse: (name) =>
      name === "createInvite" ? { status: "FAILED_PRECONDITION", details: { reason: "team-joins-closed" } } : null,
  });
  await signIn(page, `/competitions/${CID}`);
  await page.getByTestId("team-t1").getByRole("button", { name: /Create invite link/ }).click();
  await page.getByText("Teams are locked").waitFor();
  check("closed@390: a joins-closed refusal shows the locked state",
    (await page.getByRole("button", { name: /Create invite link/ }).count()) === 0);
  await context.close();
}

async function locked(browser, width) {
  const tag = `locked@${width}`;
  const { context, page, csp } = await open(browser, width, {
    doc: competitionDoc({ status: "active", startDate: "2020-01-04", endDate: "2099-01-18" }),
    invites: [{ ...makeInvite("SALE2222", "t1", "Sales"), useCount: 9 }],
  });
  await signIn(page, `/competitions/${CID}`);
  await page.getByText("Teams are locked").waitFor();
  await page.getByText("SALE-2222").waitFor();
  check(`${tag}: keeps the link's use count and Revoke`,
    (await page.getByText("9 joins").isVisible()) && (await page.getByRole("button", { name: "Revoke" }).isVisible()));
  check(`${tag}: notes the team under 5, and no other`,
    (await page.getByTestId("team-t3").getByText("Team under 5.").isVisible()) &&
    (await page.getByText(/Team under/).count()) === 1);
  check(`${tag}: no create, copy or QR buttons`,
    (await page.getByRole("button", { name: /invite link|Copy link|QR code/ }).count()) === 0);
  await layout(page, tag, csp);
  await shoot(page, page.locator('section[aria-labelledby="teams-panel-heading"]'), `team-panel-locked-${width}`);
  await shoot(page, page, `team-panel-locked-page-${width}`);
  await context.close();
}

async function flagOff(browser) {
  const form = await open(browser, 1440);
  await signIn(form.page, "/competitions/new");
  await form.page.getByLabel(/competition name/i).waitFor();
  check("flag off: no team choice on the form", (await form.page.getByText("Who competes?").count()) === 0);
  await fillBasics(form.page);
  await form.page.locator('input[type="checkbox"]').last().check(); // The visibility confirm.
  await form.page.getByRole("button", { name: "Create competition" }).click();
  await form.page.waitForURL("**/dashboard");
  check("flag off: sends no teams or sizes",
    !Object.keys(called(form.calls, "createCompetition")[0]).some((key) => /team/i.test(key)));
  await form.context.close();
  const detail = await open(browser, 1440);
  await signIn(detail.page, `/competitions/${CID}`);
  await detail.page.getByRole("heading", { name: "Invite people" }).waitFor();
  check("flag off: no team panel", (await detail.page.getByTestId("team-t1").count()) === 0);
  await detail.context.close();
}

(async () => {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const browser = await chromium.launch();
  try {
    if (FLAG_ON) {
      for (const width of [1440, 390]) {
        await createWithTeams(browser, width);
        await teamLinks(browser, width);
        await locked(browser, width);
      }
      await refusedSizes(browser);
      await refusedLink(browser);
      await closedByEngine(browser);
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
