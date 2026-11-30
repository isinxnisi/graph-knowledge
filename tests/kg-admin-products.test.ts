import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "../app/api/kg-admin/products/route";
import { KG_ADMIN_ORIGIN, KG_ADMIN_PRODUCTS_PATH, PRODUCT_MANAGER_CODEX_FRAME, PRODUCT_MANAGER_ORIGIN } from "../lib/domain/kg-admin-products";

const fixtures = vi.hoisted(() => ({
  authorized: vi.fn(),
  officialThemes: vi.fn(),
  officialProductRows: vi.fn(),
}));
vi.mock("../lib/server/kg-admin-access", async importOriginal => ({
  ...await importOriginal<typeof import("../lib/server/kg-admin-access")>(),
  adminAuthorized: fixtures.authorized,
}));
vi.mock("../lib/server/product-management-public", async importOriginal => ({
  ...await importOriginal<typeof import("../lib/server/product-management-public")>(),
  officialThemes: fixtures.officialThemes,
  officialProductRows: fixtures.officialProductRows,
}));

const theme = { id: "theme:formal", title: "Formal theme", revision: 7 };
const path = KG_ADMIN_ORIGIN + KG_ADMIN_PRODUCTS_PATH;
const example = { themeId: theme.id, themeRevision: theme.revision, market: "US",
  link: "https://www.amazon.com/dp/B000ABC123?tag=test-20" };

function promptRequest(body: unknown, origin = KG_ADMIN_ORIGIN, resource = "prompt") {
  return new Request(path + "?resource=" + resource, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: origin }, body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  fixtures.authorized.mockResolvedValue(true);
  fixtures.officialThemes.mockResolvedValue([theme]);
  fixtures.officialProductRows.mockResolvedValue([{ ...theme, productsKnown: true, published: [] }]);
});

describe("hosted KG product prompt", () => {
  it("serves the protected catalogue independently of the local companion", async () => {
    const doc = await GET(new Request(path));
    expect(doc.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'self'");
    const html = await doc.text();
    expect(html).toContain('name="kg-admin-hosted-products"');
    expect(html).toContain(`data-codex-bridge="${PRODUCT_MANAGER_ORIGIN}${PRODUCT_MANAGER_CODEX_FRAME}"`);
    expect(html).not.toContain(`src="${PRODUCT_MANAGER_ORIGIN}`);
    const catalogue = await GET(new Request(path + "?resource=catalogue"));
    expect(await catalogue.json()).toMatchObject({
      origin: "https://plunode.net", readOnly: true, officialAvailable: true, data: { items: [theme], markets: {
        UK: {label: "英国", host: "www.amazon.co.uk"}, AU: {label: "オーストラリア", host: "www.amazon.com.au"},
      } },
    });
  });

  it("creates prompts for new products and existing products whose editable revision comes from context", async () => {
    const created = await POST(promptRequest({
      ...example, image: { provenance: { id: "product:pasted:test", kind: "original", terms: "自作" } },
    }));
    const { prompt } = await created.json();
    expect(created.status).toBe(200);
    expect(prompt).toContain("接続先は https://plunode.net");
    expect(prompt).toContain("新規商品を登録");
    expect(prompt).toContain("画像はこの依頼文とは別に添付");
    const existing = await POST(promptRequest({ ...example, product: { id: "item:one" } }));
    expect(existing.status).toBe(200);
    expect((await existing.json()).prompt).toContain("context で同じ商品IDの版を取得");
    const australian = await POST(promptRequest({ ...example, market: "AU", link:"https://www.amazon.com.au/dp/B000ABC123?tag=test-22" }));
    expect(australian.status).toBe(200);
    expect((await australian.json()).prompt).toContain("販売地域は オーストラリア");
  });

  it("keeps the hosted route limited to authorized prompts against the current formal theme", async () => {
    expect((await POST(promptRequest(example, "https://another.invalid"))).status).toBe(403);
    expect((await POST(promptRequest(example, KG_ADMIN_ORIGIN, "jobs"))).status).toBe(404);
    expect((await POST(promptRequest({ ...example, themeRevision: 6 }))).status).toBe(409);
    fixtures.authorized.mockResolvedValue(false);
    expect((await POST(promptRequest(example))).status).toBe(404);
    expect((await GET(new Request(path))).status).toBe(404);
  });
});
