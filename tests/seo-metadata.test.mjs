import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import robots from "../src/app/robots.js";
import sitemap from "../src/app/sitemap.js";

test("robots 允許公開頁、擋 API、宣告 sitemap", () => {
  const r = robots();
  assert.equal(r.rules.allow, "/");
  assert.equal(r.rules.disallow, "/api/");
  assert.equal(r.sitemap, "https://kolecion.cc/sitemap.xml");
});

test("sitemap 含首頁與隱私政策正式網域", () => {
  const urls = sitemap().map((e) => e.url);
  assert.ok(urls.includes("https://kolecion.cc/"));
  assert.ok(urls.includes("https://kolecion.cc/privacy"));
});

test("layout metadata 有 canonical 與新標題，無舊模板字樣", () => {
  const layout = readFileSync(new URL("../src/app/layout.jsx", import.meta.url), "utf8");
  assert.ok(layout.includes('canonical: "https://kolecion.cc/"'));
  assert.ok(layout.includes("克雷迅人力仲介管理系統 Kolecion HR"));
  assert.ok(!layout.includes("TK SaaS"));
});
