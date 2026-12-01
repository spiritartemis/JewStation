import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { VISITOR_COOKIE, isVisitorId } from "@/lib/privacy";
import { recentViews } from "@/lib/privacy-server";
import { recommendProducts } from "@/lib/recommendations";

/**
 * 标签推荐（0.6.0 / m-1d 1.0-04）
 *
 * 三条硬规矩：
 * 1. 没有匿名访客 cookie（即没有同意个性化）→ 返回 personalized:false，
 *    前端**保持服务端渲染的原样**，不发推荐结果也不暴露浏览信息；
 * 2. 结果只回 slug，前端拿目录里的商品对象渲染，避免把商品 JSON 复制一份到接口里；
 * 3. 一律 no-store —— 推荐是跟着访客状态变的，CDN 缓存会把 A 的推荐送给 B。
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export async function GET(req: Request) {
  const url = new URL(req.url);
  const rawExclude = url.searchParams.get("exclude") ?? "";
  const excludeSlug = SLUG_RE.test(rawExclude) && rawExclude.length <= 80 ? rawExclude : "";
  const rawLimit = Number(url.searchParams.get("limit") ?? 4);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.floor(rawLimit), 1), 12) : 4;

  const jar = await cookies();
  const visitorId = jar.get(VISITOR_COOKIE)?.value;

  if (!isVisitorId(visitorId)) {
    return NextResponse.json(
      { slugs: [], personalized: false },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  // 数据库侧还会再校验一次同意状态：撤回后即使前端还留着旧 cookie，这里也拿不到历史
  const views = await recentViews(visitorId, 20);
  const items = recommendProducts(views, { excludeSlug, limit });

  return NextResponse.json(
    { slugs: items.map((p) => p.slug), personalized: views.length > 0 },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
