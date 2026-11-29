import "server-only";
import ipaddr from "ipaddr.js";
import data from "./purchase-region-ranges.json";
import type {PurchaseRegion} from "../components/PurchaseRegion";

const ipv4 = Buffer.from(data.ipv4, "base64");
const ipv6 = Buffer.from(data.ipv6, "base64");

export function inferredPurchaseRegion(headers: Pick<Headers, "get">, deployment = process.env.GRAPH_DEPLOYMENT): PurchaseRegion | null {
  const host = headers.get("host") ?? "";
  // Public production Web listens on loopback, behind Caddy's single, overwritten XFF.
  const ip = deployment === "production" && /^plunode\.net(?::443)?$/.test(host)
    ? headers.get("x-forwarded-for")
    : deployment !== "production" && host === "graph-beta.isinxnisi.com"
      ? headers.get("cf-connecting-ipv6") ?? headers.get("cf-connecting-ip")
      : null;
  if (!ip || ip.includes("%") || !ipaddr.isValid(ip)) return null;

  const address = ipaddr.process(ip);
  if (address.range() !== "unicast") return null;
  const bytes = Buffer.from(address.toByteArray());
  const ranges = address.kind() === "ipv4" ? ipv4 : ipv6;
  const width = bytes.length * 2 + 2;
  let low = 0;
  let high = ranges.length / width - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const first = middle * width;
    const last = first + bytes.length;
    const market = last + bytes.length;
    if (bytes.compare(ranges, first, last) < 0) high = middle - 1;
    else if (bytes.compare(ranges, last, market) > 0) low = middle + 1;
    else return ranges.toString("ascii", market, first + width) as PurchaseRegion;
  }
  return null;
}
