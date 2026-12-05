import assert from "node:assert/strict";
import { test } from "node:test";
import { clientIp } from "./guard";

const req = (h: Record<string, string>) => new Request("https://x.test/api", { headers: h });

test("clientIp prefers the platform-set x-real-ip and keys IPv6 on its /64", () => {
  assert.equal(clientIp(req({ "x-real-ip": "203.0.113.9", "x-forwarded-for": "1.2.3.4, 203.0.113.9" })), "203.0.113.9");
  assert.equal(clientIp(req({ "x-forwarded-for": "198.51.100.7, 10.0.0.1" })), "198.51.100.7");
  assert.equal(clientIp(req({ "x-real-ip": "2001:db8:aa:bb:1:2:3:4" })), clientIp(req({ "x-real-ip": "2001:db8:aa:bb:ffff::1" })));
  assert.equal(clientIp(req({})), null); // no shared "unknown" bucket
});
