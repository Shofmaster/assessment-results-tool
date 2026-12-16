import { describe, expect, it } from "vitest";
import { cleanShopAppUrl } from "../lib/shopAppUrl";

describe("cleanShopAppUrl", () => {
  it.each([
    ["cmp.example.com", "https://cmp.example.com/"],
    [" https://cmp.example.com/login?a=1#x ", "https://cmp.example.com/login?a=1#x"],
    ["http://corridor:8080/app", "http://corridor:8080/app"],
    ["corridor:8080/app", "https://corridor:8080/app"],
  ])("accepts %s", (raw, url) => expect(cleanShopAppUrl(raw)).toBe(url));

  it.each(["", "my software", "javascript:alert(1)", "data:text/html,x", "file:///c:/x", "https://me:pw@cmp.example.com"])(
    "refuses %s",
    (raw) => expect(cleanShopAppUrl(raw)).toBeNull(),
  );
});
