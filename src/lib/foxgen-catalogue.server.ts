import { callFoxgenAction } from "./foxgen-actions.server";
import { catalogueAction, type CatalogueProduct } from "./foxgen-catalogue";
import { logger } from "./logger";

export interface CataloguePushFailure {
  product_id: string;
  name: string;
  error: string;
}

export interface CataloguePushResult {
  pushed: number;
  failed: number;
  failures: CataloguePushFailure[];
}

/** Await bounded batches: no detached work that can be lost when the worker stops. */
export async function pushFoxgenCatalogue(
  products: CatalogueProduct[],
): Promise<CataloguePushResult> {
  let pushed = 0;
  let failed = 0;
  const failures: CataloguePushFailure[] = [];
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(4, products.length) }, async () => {
      while (cursor < products.length) {
        const product = products[cursor++];
        if (!product) continue;
        try {
          const result = await callFoxgenAction({
            ...catalogueAction(product),
            request_id: crypto.randomUUID(),
          });
          if (result.ok) pushed++;
          else {
            failed++;
            if (failures.length < 25) {
              failures.push({ product_id: product.id, name: product.name, error: result.error });
            }
            logger.warn("Foxy AI Hub catalogue push failed, local catalogue retained", {
              product_id: product.id,
              error: result.error,
            });
          }
        } catch {
          failed++;
          if (failures.length < 25) {
            failures.push({
              product_id: product.id,
              name: product.name,
              error: "Could not reach Foxy AI Hub Store.",
            });
          }
          logger.warn("Foxy AI Hub catalogue push failed, local catalogue retained", {
            product_id: product.id,
          });
        }
      }
    }),
  );
  return { pushed, failed, failures };
}
