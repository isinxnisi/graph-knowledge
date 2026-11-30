import {expect, it, vi} from "vitest";
vi.mock("server-only", () => ({}));
import {inferredPurchaseRegion} from "../app/purchase-region";

const production = (ip: string) => inferredPurchaseRegion(new Headers({host:"plunode.net","x-forwarded-for":ip}),"production");

it("finds the supported storefront from the production proxy's IPv4 and IPv6 address", () => {
  expect(production("1.0.16.1")).toBe("JP");
  expect(production("::ffff:8.8.8.8")).toBe("US");
  expect(production("81.2.69.142")).toBe("UK");
  expect(production("1.0.0.1")).toBe("AU");
  expect(production("2400:8500::1")).toBe("JP");
  expect(production("80.128.0.1")).toBeNull();
});

it("uses only the expected ingress headers and falls back for private, missing or ambiguous addresses", () => {
  const headers = new Headers({host:"plunode.net","x-forwarded-for":"8.8.8.8, 1.0.16.1","cf-connecting-ip":"8.8.8.8","cf-ipcountry":"JP"});
  expect(inferredPurchaseRegion(headers,"production")).toBeNull();
  expect(production("192.168.0.1")).toBeNull();
  headers.set("host","localhost:3200");
  expect(inferredPurchaseRegion(headers,"beta")).toBeNull();
  headers.set("host","graph-beta.isinxnisi.com");
  headers.set("cf-connecting-ipv6","2400:8500::1");
  expect(inferredPurchaseRegion(headers,"beta")).toBe("JP");
  expect(inferredPurchaseRegion(headers,"production")).toBeNull();
});
