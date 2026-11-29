import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { KG_ADMIN_ORIGIN, PRODUCT_MANAGER_CODEX_FRAME, PRODUCT_MANAGER_ORIGIN } from "../../../../lib/domain/kg-admin-products";
import { productMarkets, productPromptInput } from "../../../../lib/domain/product-management";
import { adminAuthorized, ADMIN_HEADERS, ADMIN_PRODUCT_DOCUMENT_HEADERS } from "../../../../lib/server/kg-admin-access";
import { MemberError, memberInput } from "../../../../lib/server/member/http";
import { conversationPrompt } from "../../../../lib/domain/product-management-prompt";
import { officialOrigin, officialProductRows, officialThemes } from "../../../../lib/server/product-management-public";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: ADMIN_HEADERS });
}

export async function GET(request: Request) {
  if (!await adminAuthorized(request.headers)) return new Response(null, { status: 404, headers: ADMIN_HEADERS });
  const resource = new URL(request.url).searchParams.get("resource");
  if (resource === null) {
    const html = await readFile(join(process.cwd(), "scripts/product-management/index.html"), "utf8");
    return new Response(html.replace("</head>", `<meta name="kg-admin-hosted-products" data-codex-bridge="${PRODUCT_MANAGER_ORIGIN}${PRODUCT_MANAGER_CODEX_FRAME}"></head>`), {
      headers: { ...ADMIN_PRODUCT_DOCUMENT_HEADERS, "Content-Type": "text/html; charset=utf-8" },
    });
  }
  if (resource !== "catalogue") return json({ message: "指定した操作はありません。" }, 404);
  const themes = await officialThemes().catch(() => null);
  const items = themes ? await officialProductRows(themes) : [];
  return json({
    origin: officialOrigin, readOnly: true, officialAvailable: themes !== null,
    productAvailable: items.every(item => item.productsKnown), data: { markets: productMarkets, items },
  });
}

export async function POST(request: Request) {
  if (!await adminAuthorized(request.headers)) return new Response(null, { status: 404, headers: ADMIN_HEADERS });
  if (new URL(request.url).searchParams.get("resource") !== "prompt") return json({ message: "指定した操作はありません。" }, 404);
  if (request.headers.get("origin") !== KG_ADMIN_ORIGIN) return json({ message: "KGデータ管理から操作してください。" }, 403);
  try {
    const input = await memberInput(request, productPromptInput);
    const theme = (await officialThemes()).find(item => item.id === input.themeId);
    if (!theme || theme.revision !== input.themeRevision) {
      return json({ message: "正式テーマの公開版が更新されました。一覧を読み直してください。" }, 409);
    }
    return json({ prompt: conversationPrompt(input, officialOrigin, randomUUID(), new Date().toISOString()) });
  } catch (error) {
    return error instanceof MemberError
      ? json({ message: "リンク、販売地域、画像の由来を確認してください。" }, error.status)
      : json({ message: "正式テーマの情報を確認できませんでした。" }, 502);
  }
}
