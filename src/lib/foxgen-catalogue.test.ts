import { afterEach, describe, expect, it, vi } from "vitest";
import { catalogueAction } from "./foxgen-catalogue";
import { pushFoxgenCatalogue } from "./foxgen-catalogue.server";
import { syncProducts } from "./store.server";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

vi.mock("./reseller-api.server", () => ({
  ResellerAPI: class {
    getProducts() {
      return Promise.resolve([
        {
          id: "p-1",
          name: "License",
          description: "One seat",
          wholesale_price: 10,
          stock: 3,
          image_url: "https://example.test/product.jpg",
        },
      ]);
    }
  },
  ResellerError: class extends Error {},
}));
vi.mock("./telegram.server", () => ({ esc: (s: string) => s, sendMessage: vi.fn() }));

const product = {
  id: "p-1",
  name: "License",
  description: "One seat",
  selling_price: 12,
  stock_count: 3,
};
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("one-way Store catalogue push", () => {
  it("sends exact Store contract, omits nulls, and includes INR/Stars only when known", () => {
    expect(catalogueAction(product)).toEqual({
      action: "upsert_product",
      reseller_product_id: "p-1",
      name: "License",
      short_description: "One seat",
      price_usdt: 12,
      stock_quantity: 3,
    });
    const minimal = catalogueAction({
      id: "p-null",
      name: "Minimal",
      description: null,
      selling_price: 9,
      stock_count: null,
      image_url: null,
      price_inr: null,
      price_stars: null,
    });
    expect(minimal).toEqual({
      action: "upsert_product",
      reseller_product_id: "p-null",
      name: "Minimal",
      price_usdt: 9,
    });
    expect("short_description" in minimal).toBe(false);
    expect("stock_quantity" in minimal).toBe(false);
    expect("price_inr" in minimal).toBe(false);
    expect("price_stars" in minimal).toBe(false);
    expect("image_url" in minimal).toBe(false);
    expect(
      catalogueAction({
        ...product,
        price_inr: 999,
        price_stars: 450,
        image_url: "https://example.test/product.jpg",
      }),
    ).toEqual({
      action: "upsert_product",
      reseller_product_id: "p-1",
      name: "License",
      short_description: "One seat",
      price_usdt: 12,
      price_inr: 999,
      price_stars: 450,
      stock_quantity: 3,
      image_url: "https://example.test/product.jpg",
    });
  });
  it("attempts every product once with the existing action key, continuing after rejection", async () => {
    vi.stubEnv("SHOP_CRM_ACTION_KEY", "test-fixture");
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response("rejected", { status: 422 }))
      .mockResolvedValueOnce(Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetcher);
    const result = await pushFoxgenCatalogue([product, { ...product, id: "p-2" }]);
    expect(result).toMatchObject({ pushed: 1, failed: 1 });
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0]?.product_id).toBe("p-1");
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[0]?.[0]).toBe("https://foxyaihub.com/api/public/shop/v1/actions");
    expect(fetcher.mock.calls[0]?.[1].headers.Authorization).toBe("Bearer test-fixture");
    expect(fetcher.mock.calls[0]?.[1].headers["Idempotency-Key"]).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });
  it("keeps a completed native sync successful when every Store push fails", async () => {
    vi.stubEnv("SHOP_CRM_ACTION_KEY", "test-fixture");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const writes: string[] = [];
    const db = {
      from: (table: string) => ({
        select: () => Promise.resolve({ data: [], error: null }),
        upsert: (rows: unknown) => {
          writes.push(table);
          if (table === "products")
            expect(rows).toEqual([
              expect.objectContaining({ id: "p-1", selling_price: 12, stock_count: 3 }),
            ]);
          return Promise.resolve({ error: null });
        },
      }),
    } as unknown as SupabaseClient<Database>;
    const fetcher = vi.fn().mockImplementation(() => {
      expect(writes).toEqual(["products", "settings"]);
      return Promise.reject(new Error("timeout"));
    });
    vi.stubGlobal("fetch", fetcher);
    expect(await syncProducts(db)).toMatchObject({ count: 1, shopPush: { pushed: 0, failed: 1 } });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetcher.mock.calls[0]?.[1].body)).toEqual({
      ...catalogueAction(product),
      image_url: "https://example.test/product.jpg",
    });
  });
});
