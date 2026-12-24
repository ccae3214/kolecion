import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const compose = readFileSync(new URL("../docker-compose.yml", import.meta.url), "utf8");
const envExample = readFileSync(new URL("../.env.example", import.meta.url), "utf8");

function serviceBlock(name) {
  const start = compose.indexOf(`\n  ${name}:\n`);
  assert.notEqual(start, -1, `${name} service exists`);
  const rest = compose.slice(start + 1);
  const next = rest.slice(1).search(/\n  [a-z][a-z0-9-]*:\n|\nvolumes:/);
  return next === -1 ? rest : rest.slice(0, next + 1);
}

test("cloudflared 為正式入口（無 profile）、token 只走 env、restart 與 log 輪替齊全", () => {
  const block = serviceBlock("cloudflared");
  assert.match(block, /image: cloudflare\/cloudflared:/);
  assert.doesNotMatch(block, /profiles:/);
  assert.match(block, /command: tunnel --no-autoupdate run/);
  assert.match(block, /TUNNEL_TOKEN=\$\{CLOUDFLARE_TUNNEL_TOKEN/);
  assert.match(block, /restart: unless-stopped/);
  assert.match(block, /logging: \*default-logging/);
  assert.doesNotMatch(block, /eyJ[A-Za-z0-9_-]{20,}/, "token 不可寫死在 compose");
});

test(".env.example 有 tunnel token 佔位且為空值", () => {
  assert.match(envExample, /^CLOUDFLARE_TUNNEL_TOKEN=$/m);
});

test("網站 DDNS 已刪、TURN DDNS 保留（第 19 項定案）", () => {
  assert.doesNotMatch(compose, /\n  cloudflare-ddns:\n/);
  assert.match(compose, /\n  cloudflare-ddns-turn:\n/);
  assert.match(compose, /127\.0\.0\.1:80:80/, "nginx 只綁本機，入口只剩 Tunnel");
});
