import type { Product } from "./types";
import { getAllProducts } from "./products";

/**
 * 标签推荐算法（0.6.0 / m-1d 1.0-04）
 *
 * 判据来自 docs/gd-m1d-bootstrap.md B-4.6 / B-4.7：
 *   · 按近期浏览商品的标签匹配相似商品；
 *   · 排除当前商品、售罄孤品与不可售商品；
 *   · 标签不足时回退新品 / 爆款 / 同品类，**绝不给出空白推荐位**；
 *   · 只处理已同意个性化并真的拿到浏览历史的请求（调用方负责把关）。
 *
 * 这是纯函数：同一份输入必得同一份输出，便于在验收脚本里直接对照。
 * 标签跟着 ViewTracker 的口径走（`category:` / `style:` / `material:` / …），
 * 两边必须同步改，否则会出现「记录了但匹配不上」。
 */

export type ViewedProduct = { slug: string; tags: string[]; viewedAt: string };

export type RecommendOptions = {
  /** 详情页要排除自己 */
  excludeSlug?: string;
  limit?: number;
};

const WEIGHT: Record<string, number> = {
  category: 4,
  style: 3,
  material: 2,
  occasion: 1,
  collection: 1,
};

/** 维度前缀 → 权重；没登记的前缀不算分，避免脏标签影响排序 */
function weightOf(tag: string): number {
  const i = tag.indexOf(":");
  if (i <= 0) return 0;
  return WEIGHT[tag.slice(0, i)] ?? 0;
}

function sellable(p: Product): boolean {
  // 售罄孤品必定排除；可补货款库存为 0 时同样不推荐（站内没有预订流程）
  return p.status === "active" && p.stock > 0;
}

function tagsOf(p: Product): string[] {
  return [
    `category:${p.category}`,
    ...p.tags.style.map((t) => `style:${t}`),
    ...p.tags.material.map((t) => `material:${t}`),
    ...(p.tags.occasion ?? []).map((t) => `occasion:${t}`),
    ...(p.tags.collection ?? []).map((t) => `collection:${t}`),
  ];
}

/** 越近的浏览越重要：24 小时内接近满权重，越往后按天衰减 */
function freshness(viewedAt: string): number {
  const t = Date.parse(viewedAt);
  if (!Number.isFinite(t)) return 0.3;
  const days = Math.max(0, (Date.now() - t) / 86_400_000);
  return 1 / (1 + days);
}

/**
 * 计算推荐。
 * @param views 服务端返回的近期浏览（已按时间倒序），没有就走兜底
 */
export function recommendProducts(
  views: ViewedProduct[],
  options: RecommendOptions = {},
): Product[] {
  const limit = Math.min(Math.max(options.limit ?? 4, 1), 12);
  const all = getAllProducts();

  // 排除当前商品 + 所有不可售；这一步在任何分支都要做，兜底也不例外
  const pool = all.filter(
    (p) => p.slug !== options.excludeSlug && sellable(p),
  );

  // 统计标签权重：同一标签被多次浏览会累加，越近看得越重
  const score = new Map<string, number>();
  for (const v of views) {
    const f = freshness(v.viewedAt);
    if (f <= 0) continue;
    for (const tag of v.tags ?? []) {
      const w = weightOf(tag);
      if (w <= 0) continue;
      score.set(tag, (score.get(tag) ?? 0) + w * f);
    }
  }

  const ranked = pool
    .map((p) => {
      const matched = tagsOf(p).reduce((sum, tag) => sum + (score.get(tag) ?? 0), 0);
      return { product: p, matched };
    })
    .filter((x) => x.matched > 0)
    .sort(
      (a, b) =>
        b.matched - a.matched || b.product.createdAt.localeCompare(a.product.createdAt),
    );

  if (ranked.length) return ranked.slice(0, limit).map((x) => x.product);

  // —— 兜底：没有历史 / 历史与在售商品完全不匹配 ——
  // 新品优先（按 createdAt 倒序），新品本身就是最近的爆款候选；
  // 全部在售商品都在这里，所以永远填得满（B-4.6「不留空白推荐位」）。
  const newest = [...pool].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return newest.slice(0, limit);
}
