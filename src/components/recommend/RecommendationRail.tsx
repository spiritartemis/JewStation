"use client";

import { useEffect, useState } from "react";
import { ProductRail } from "@/components/home/ProductRail";
import type { SectionTone } from "@/components/Section";
import type { Locale } from "@/i18n/config";
import { CONSENT_COOKIE, parseConsent } from "@/lib/privacy";
import { getProductBySlug } from "@/lib/products";
import type { Product } from "@/lib/types";

/**
 * 推荐位：服务端给兜底内容，客户端在**已同意个性化**时替换（0.6.0 / 1.0-05）
 *
 * 为什么不在服务端直接算：同意状态在 HttpOnly cookie 里，页面是静态输出，
 * 服务端渲染时看不到访客身份。让客户端先渲染一份确定的兜底，再按需换掉，
 * 既能首屏不空，也不会给没同意的人发任何推荐请求（B-4.1 / B-4.7）。
 *
 * 接口失败一律保留兜底内容 —— 推荐位不该因为一次网络抖动就消失。
 */
export function RecommendationRail({
  title,
  description,
  locale,
  fallbackProducts,
  excludeSlug,
  href,
  tone,
  layout = "rail",
  limit = 4,
}: {
  title: string;
  description?: string;
  locale: Locale;
  fallbackProducts: Product[];
  excludeSlug?: string;
  href?: string;
  tone?: SectionTone;
  layout?: "rail" | "pair";
  limit?: number;
}) {
  const [products, setProducts] = useState<Product[]>(fallbackProducts);

  useEffect(() => {
    // 没同意就什么都不做：连请求都不发，兜底内容原样留在页面上
    const hit = document.cookie
      .split(";")
      .map((c) => c.trim())
      .find((c) => c.startsWith(`${CONSENT_COOKIE}=`));
    const scope = parseConsent(hit ? decodeURIComponent(hit.slice(CONSENT_COOKIE.length + 1)) : null);
    if (!scope?.personalisation) return;

    const controller = new AbortController();
    const params = new URLSearchParams({ limit: String(limit) });
    if (excludeSlug) params.set("exclude", excludeSlug);

    void fetch(`/api/recommendations?${params.toString()}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { slugs?: string[]; personalized?: boolean } | null) => {
        if (!data?.personalized || !Array.isArray(data.slugs) || data.slugs.length === 0) return;
        const next = data.slugs
          .map((slug) => getProductBySlug(slug))
          .filter((p): p is Product => Boolean(p));
        if (next.length) setProducts(next);
      })
      .catch(() => {
        /* 失败保留兜底，不打扰用户 */
      });

    return () => controller.abort();
  }, [excludeSlug, limit]);

  return (
    <ProductRail
      title={title}
      description={description}
      products={products}
      locale={locale}
      href={href}
      tone={tone}
      layout={layout}
    />
  );
}
