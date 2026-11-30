export interface CatalogueProduct {
  id: string;
  name: string;
  description: string | null;
  selling_price: number;
  stock_count: number | null;
  image_url?: string | null;
  price_inr?: number | null;
  price_stars?: number | null;
}

export function catalogueAction(product: CatalogueProduct) {
  const description = typeof product.description === "string" ? product.description.trim() : "";
  const imageUrl = typeof product.image_url === "string" ? product.image_url.trim() : "";
  const payload: {
    action: "upsert_product";
    reseller_product_id: string;
    name: string;
    price_usdt: number;
    short_description?: string;
    stock_quantity?: number;
    image_url?: string;
    price_inr?: number;
    price_stars?: number;
  } = {
    action: "upsert_product",
    reseller_product_id: product.id,
    name: product.name,
    price_usdt: product.selling_price,
  };
  if (description) payload.short_description = description;
  if (typeof product.price_inr === "number" && Number.isFinite(product.price_inr)) {
    payload.price_inr = product.price_inr;
  }
  if (typeof product.price_stars === "number" && Number.isFinite(product.price_stars)) {
    payload.price_stars = product.price_stars;
  }
  if (typeof product.stock_count === "number" && Number.isFinite(product.stock_count)) {
    payload.stock_quantity = product.stock_count;
  }
  if (imageUrl) payload.image_url = imageUrl;
  return payload;
}