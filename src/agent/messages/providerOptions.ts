import type { SharedV4ProviderOptions as ProviderOptions } from "@ai-sdk/provider";
import { omit } from "es-toolkit";
export function omitToolItemIds(value: ProviderOptions): ProviderOptions | undefined {
  const cleanedProviders = Object.entries(value).flatMap(([provider, options]) => {
    const cleaned = omit(options, ["itemId"]);
    return Object.keys(cleaned).length > 0 ? [[provider, cleaned] as const] : [];
  });
  return cleanedProviders.length > 0 ? Object.fromEntries(cleanedProviders) : undefined;
}
