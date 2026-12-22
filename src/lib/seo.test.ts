import { describe, expect, it, vi } from "vitest";
import { metadata as home } from "@/app/page";
import { metadata as about } from "@/app/about/page";
import { metadata as accountDeletion } from "@/app/account-deletion/page";
import { metadata as download } from "@/app/download/page";
import { metadata as pricing } from "@/app/pricing/page";
import { metadata as privacy } from "@/app/privacy/page";
import { metadata as support } from "@/app/support/page";
import { metadata as terms } from "@/app/terms/page";
import { metadata as workplace } from "@/app/workplace-step-challenge/page";
import sitemap from "@/app/sitemap";
import { metadata as layout } from "@/app/layout";

vi.mock("next/font/google", () => {
  const font = () => ({ variable: "" });
  return { Plus_Jakarta_Sans: font, Fraunces: font };
});

const PAGES = {
  "/": home,
  "/pricing": pricing,
  "/workplace-step-challenge": workplace,
  "/about": about,
  "/privacy": privacy,
  "/terms": terms,
  "/account-deletion": accountDeletion,
  "/download": download,
  "/support": support,
};

describe("public page metadata", () => {
  it("covers every page in the sitemap", () => {
    const paths = sitemap().map((entry) => new URL(entry.url).pathname);
    expect(Object.keys(PAGES).sort()).toEqual(paths.sort());
  });

  it.each(Object.entries(PAGES))("%s names itself as canonical and in its preview", (path, meta) => {
    expect(meta.alternates?.canonical).toBe(path);
    expect(meta.openGraph?.url).toBe(path);
    expect(meta.openGraph?.images).toBeTruthy();
  });

  it("gives every page its own title and description", () => {
    const all = Object.values(PAGES);
    expect(new Set(all.map((m) => m.title)).size).toBe(all.length);
    expect(new Set(all.map((m) => m.description)).size).toBe(all.length);
  });

  it("sets no canonical in the root layout, where every page would inherit it", () => {
    expect(layout.alternates).toBeUndefined();
  });
});
