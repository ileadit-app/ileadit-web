/* eslint-disable */
/**
 * WEB-INVITE-FALLBACK-1 end-to-end check of the signed-out poster page.
 *
 * Not part of `npm test` (no browser dependency in this repo). Run against a
 * production build that was built with placeholder NEXT_PUBLIC_FIREBASE_*
 * values (project ileadit-app, so the shipped CSP allows the callable host):
 *
 *   npx next start -p 3417
 *   PLAYWRIGHT_CORE=<path to playwright-core> BASE_URL=http://localhost:3417 \
 *     SHOT_DIR=<dir> node e2e/invite-fallback.e2e.cjs
 *
 * The `previewInvite` callable is answered by Playwright (generic sample data
 * only), so no engine is needed. Everything else is the real page, CSP and all.
 */
const path = require("node:path");
const QRCode = require("qrcode");
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");

const BASE = process.env.BASE_URL || "http://localhost:3417";
const SHOT_DIR = process.env.SHOT_DIR || path.join(process.cwd(), "e2e-shots");

const UA = {
  iphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
  android:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
  desktop:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
};
const VIEWPORTS = { phone: { width: 390, height: 844 }, desktop: { width: 1440, height: 900 } };

const PREVIEW = {
  available: true,
  competitionId: "comp1",
  competitionName: "Weekly Coffee Cup",
  description: "A week of free coffee",
  startDate: "2027-01-11",
  endDate: "2027-01-17",
  durationDays: 7,
  status: "active",
  dayNumber: 2,
  playerCount: 214,
};
const shopAnswer = (status) => ({
  ...PREVIEW,
  inviteCode: "AAAA2222",
  shop: {
    code: "BEAN26",
    shopName: "The Bean Counter",
    roundNumber: 2,
    roundCount: 3,
    startDay: "2027-01-11",
    endDay: "2027-01-17",
    status,
  },
});

/** Hostile text, long enough to push the page sideways if it did not wrap. */
const NASTY = `"'><img src=x onerror="alert(1)"><script>alert(1)</script>../../` + "W".repeat(300);
const nastyAnswer = () => {
  const answer = shopAnswer("active");
  answer.competitionName = answer.description = answer.shop.shopName = NASTY;
  return answer;
};
const LOOKUP_FAILS = () => {
  throw new Error("lookup fails");
};

const STATES = [
  { name: "iphone", ua: UA.iphone, code: "BEAN26", answer: () => shopAnswer("active") },
  { name: "android", ua: UA.android, code: "BEAN26", answer: () => shopAnswer("active") },
  { name: "desktop", ua: UA.desktop, code: "BEAN26", answer: () => shopAnswer("active") },
  { name: "finished", ua: UA.iphone, code: "BEAN26", answer: () => shopAnswer("finished") },
  { name: "plain-invite-iphone", ua: UA.iphone, code: "AAAA2222", answer: () => PREVIEW },
  // Behaviour only below: no round 2 picture to compare with.
  { name: "hostile-iphone", ua: UA.iphone, code: "BEAN26", path: "%22..%2FBEAN26%3E", answer: nastyAnswer },
  { name: "hostile-desktop", ua: UA.desktop, code: "BEAN26", path: "%22..%2FBEAN26%3E", answer: nastyAnswer },
  { name: "shop-finished-reason", ua: UA.iphone, code: "BEAN26", answer: () => ({ available: false, reason: "shop-finished" }) },
  { name: "unknown-shop-code", ua: UA.iphone, code: "NPE99", answer: () => ({ available: false, reason: "unavailable" }) },
  { name: "unrecognised-code", ua: UA.iphone, code: "NOTAREALCODE", path: "%3Cscript%3Ealert(1)%3C%2Fscript%3E", answer: () => PREVIEW },
  { name: "failed-lookup", ua: UA.iphone, code: "BEAN26", answer: LOOKUP_FAILS },
];
const SHOP_LINK = "https://ileadit.co.uk/invite/BEAN26";

/** Reads the DRAWN QR back, module by module, and compares it with the QR of `expected`. */
async function qrDraws(img, expected) {
  const { size, data } = QRCode.create(expected).modules;
  const drawn = await img.evaluate((node, n) => {
    const canvas = document.createElement("canvas");
    canvas.width = node.naturalWidth;
    canvas.height = node.naturalHeight;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(node, 0, 0);
    const step = node.naturalWidth / (n + 2); // One module of margin each side.
    const bits = [];
    for (let row = 0; row < n; row++)
      for (let col = 0; col < n; col++)
        bits.push(ctx.getImageData((col + 1.5) * step, (row + 1.5) * step, 1, 1).data[0] < 128 ? 1 : 0);
    return bits;
  }, size);
  return drawn.length === data.length && drawn.every((bit, i) => bit === Number(data[i]));
}

const results = [];
function check(label, ok, extra = "") {
  results.push({ label, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${extra ? "  (" + extra + ")" : ""}`);
}

async function openState(browser, state, viewportName) {
  const context = await browser.newContext({
    userAgent: state.ua,
    viewport: VIEWPORTS[viewportName],
    isMobile: state.ua === UA.iphone || state.ua === UA.android ? viewportName === "phone" : false,
    hasTouch: state.ua !== UA.desktop && viewportName === "phone",
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await context.newPage();
  const cspViolations = [];
  const dialogs = [];
  page.on("dialog", (d) => {
    dialogs.push(d.message());
    void d.dismiss();
  });
  page.on("console", (m) => {
    if (/content security policy/i.test(m.text())) cspViolations.push(m.text());
  });
  await page.route("**/previewInvite", async (route) => {
    const cors = {
      "access-control-allow-origin": BASE,
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "POST, OPTIONS",
    };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const sent = JSON.parse(route.request().postData() || "{}").data?.code;
    let status = 200;
    let body = { result: { available: false } };
    if (String(sent).replace(/[^A-Za-z0-9]/g, "").toUpperCase() === state.code) {
      try {
        body = { result: state.answer() };
      } catch {
        status = 500;
        body = { error: { status: "INTERNAL", message: "INTERNAL" } };
      }
    }
    return route.fulfill({
      status,
      headers: { ...cors, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  });
  await page.goto(`${BASE}/invite/${state.path || state.code}`, { waitUntil: "networkidle" });
  return { context, page, cspViolations, dialogs };
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const state of STATES) {
      for (const viewportName of ["phone", "desktop"]) {
        const { context, page, cspViolations, dialogs } = await openState(browser, state, viewportName);
        await page.locator("h1").first().waitFor({ timeout: 15000 });
        await page.waitForTimeout(400);
        const shot = path.join(SHOT_DIR, `${state.name}-${viewportName === "phone" ? "390x844" : "1440x900"}.png`);
        await page.screenshot({ path: shot, fullPage: true });
        console.log(`shot  ${shot}`);

        const tag = `${state.name}@${viewportName}`;
        const scrollW = await page.evaluate(() => document.documentElement.scrollWidth);
        check(`${tag}: no sideways scroll`, scrollW <= VIEWPORTS[viewportName].width, `scrollWidth ${scrollW}`);
        check(`${tag}: no CSP violations`, cspViolations.length === 0, cspViolations[0] || "");

        check(`${tag}: no script ran`, dialogs.length === 0, dialogs[0] || "");

        check(`${tag}: no site menu or site footer`, (await page.locator("nav, footer").count()) === 0);
        check(`${tag}: no sign-in link`, (await page.getByRole("link", { name: /sign in/i }).count()) === 0);

        // Behaviour checks run once per state, on the viewport the visitor would really have.
        if (viewportName === (state.ua === UA.desktop ? "desktop" : "phone")) {
          const text = await page.locator("body").innerText();
          if (state.name === "iphone" || state.name === "plain-invite-iphone") {
            check(`${tag}: ONE store control: App Store "coming soon" (no listing yet), no Play badge`, /Coming soon to the\s+App Store/i.test(text) && (await page.getByAltText("Get it on Google Play").count()) === 0);
            const openIt = await page.getByRole("link", { name: "Already have ileadit? Open it" }).getAttribute("href");
            check(`${tag}: Open it deep link`, openIt === "ileadit://invite/AAAA2222", openIt);
            check(`${tag}: three steps`, (await page.locator("ol li").count()) === 3);
            check(`${tag}: scan-any-day note`, /Days before you join score 0\./.test(text));
            const codeText = (await page.getByTestId("invite-code").innerText()).trim();
            check(`${tag}: code panel shows the code`, codeText === (state.name === "iphone" ? "BEAN26" : "AAAA2222"), codeText);
            const codeBox = await page.getByTestId("invite-code").boundingBox();
            const copyBox = await page.getByRole("button", { name: /copy code/i }).boundingBox();
            check(`${tag}: Copy code sits beside the code`, copyBox.x >= codeBox.x + codeBox.width && copyBox.y < codeBox.y + codeBox.height);
            await page.getByRole("button", { name: /copy code/i }).click();
            await page.getByRole("button", { name: "Copied" }).waitFor();
            const clip = await page.evaluate(() => navigator.clipboard.readText());
            check(`${tag}: Copy code puts the plain code on the clipboard and says Copied`, clip === codeText, clip);
            const shot2 = path.join(SHOT_DIR, `${state.name}-390x844-copied.png`);
            await page.screenshot({ path: shot2, fullPage: true });
            console.log(`shot  ${shot2}`);
            if (state.name === "iphone") {
              check(`${tag}: shop and round line`, /The Bean Counter/.test(text) && /Round 2 of 3 · Mon 11 to Sun 17 Jan/i.test(text));
              check(`${tag}: prize and player count`, /this round's prize/i.test(text) && /A week of free coffee/.test(text) && /214 players in this round/.test(text));
            } else {
              check(`${tag}: competition wording, no shop round or prize ticket`, /214 players in this competition/.test(text) && !/prize/i.test(text) && !/round/i.test(text));
            }
          }
          if (state.name === "android") {
            check(`${tag}: Google Play badge with official alt text`, (await page.getByRole("link", { name: "Get it on Google Play" }).count()) === 1);
            check(`${tag}: no App Store control and no code panel`, !/App Store/.test(text) && (await page.getByTestId("invite-code").count()) === 0);
            check(`${tag}: Open it link present`, (await page.getByRole("link", { name: "Already have ileadit? Open it" }).count()) === 1);
            const img = await page.getByAltText("Get it on Google Play").evaluate((i) => i.complete && i.naturalWidth > 0);
            check(`${tag}: Play badge image loaded`, img);
          }
          if (state.name === "android" || state.name === "desktop") {
            const href = await page.getByRole("link", { name: "Get it on Google Play" }).getAttribute("href");
            check(`${tag}: Play link carries the invite`, new URL(href).searchParams.get("referrer") === "invite=BEAN26", href);
          }
          if (state.name.startsWith("hostile")) {
            check(`${tag}: hostile text shown as text`, (await page.locator("h1").first().textContent()).includes(NASTY));
            check(`${tag}: no injected elements`, (await page.locator("img[src='x'], [onerror]").count()) === 0);
            const hrefs = await page.locator("a").evaluateAll((all) => all.map((a) => a.getAttribute("href")));
            const allowed = (h) =>
              h === "#main-content" || h === "/" || h === "ileadit://invite/AAAA2222" || (h.startsWith("https://play.google.com/store/apps/details?") && h.endsWith("&referrer=invite%3DBEAN26"));
            check(`${tag}: links unchanged`, hrefs.length > 0 && hrefs.every(allowed), hrefs.join(" "));
          }
          if (state.name === "desktop" || state.name === "hostile-desktop") {
            const img = page.getByAltText(/^QR code for/);
            await img.waitFor();
            check(`${tag}: the drawn QR is exactly the QR of ${SHOP_LINK}`, await qrDraws(img, SHOP_LINK));
            check(`${tag}: (control) and not of another invite`, !(await qrDraws(img, SHOP_LINK.replace("BEAN26", "BEAN27"))));
          }
          if (state.name === "shop-finished-reason") {
            check(`${tag}: finished state without a shop name`, /This shop's rounds have finished/.test(text) && /The rounds are done\./.test(text));
          }
          if (/^(unknown-shop-code|unrecognised-code|failed-lookup)$/.test(state.name)) {
            const failed = state.name === "failed-lookup";
            check(`${tag}: ${failed ? "error" : "not available"}, never an invitation`, (failed ? /We couldn't load this invite/ : /This invite isn't available/).test(text) && !/invited/i.test(text));
            check(`${tag}: Try again ${failed ? "offered" : "not offered"}`, (await page.getByRole("button", { name: "Try again" }).count()) === (failed ? 1 : 0));
          }
          if (state.name === "failed-lookup") {
            state.answer = () => shopAnswer("active");
            await page.getByRole("button", { name: "Try again" }).click();
            await page.getByRole("heading", { name: /The Bean Counter/ }).waitFor();
            check(`${tag}: Try again recovers`, true);
            state.answer = LOOKUP_FAILS;
          }
          if (state.name === "desktop") {
            const qr = page.getByAltText(/^QR code for https:\/\/ileadit\.co\.uk\/invite\/BEAN26$/);
            await qr.waitFor();
            check(`${tag}: QR is labelled with the shop link`, (await qr.count()) === 1);
            check(`${tag}: Play badge and Open it shown, no code panel`, (await page.getByRole("link", { name: "Get it on Google Play" }).count()) === 1 && (await page.getByRole("link", { name: "Already have ileadit? Open it" }).count()) === 1 && (await page.getByTestId("invite-code").count()) === 0);
            check(`${tag}: App Store shown as coming soon`, /Coming soon to the\s+App Store/i.test(text));
          }
          if (state.name === "finished") {
            check(`${tag}: finished state`, /This shop's rounds have finished/.test(text) && /All 3 rounds at The Bean Counter are done\./.test(text));
            check(`${tag}: Look for other competitions -> /`, (await page.getByRole("link", { name: "Look for other competitions" }).getAttribute("href")) === "/");
            check(`${tag}: no code panel`, (await page.getByTestId("invite-code").count()) === 0);
          }
        }
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
