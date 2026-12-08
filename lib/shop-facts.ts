import type { ShopFacts } from "./types";

export const shopFactLimits={name:100,hours:250,address:250,services:500,priceNotes:350};

export function readShopFacts(value:unknown):ShopFacts | null {
  if (!value || typeof value!=="object" || Array.isArray(value)) return null;
  const fields=value as Record<keyof ShopFacts,unknown>;
  const copy={name:"",hours:"",address:"",services:"",priceNotes:""};
  for (const key of Object.keys(copy) as (keyof ShopFacts)[]) {
    const item=fields[key] ?? "";
    if (typeof item!=="string" || item.length>shopFactLimits[key]) return null;
    copy[key]=item.replace(/[\p{Cc}\s]+/gu," ").trim();
  }
  return copy.name ? copy : null;
}
