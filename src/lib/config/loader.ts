/**
 * loader.ts
 *
 * Reads and validates config/*.json files. Strips _comment keys at runtime
 * so config objects are clean for consumption by hooks and components.
 *
 * Consumed by: screens, hooks
 */

import presetsConfigRaw from "@config/presets.config.json";
import brandingConfigRaw from "@config/branding.config.json";
import { presetsConfigSchema, brandingConfigSchema } from "./schema";
import type { PresetsConfig, BrandingConfig } from "@/types/config";

/** Recursively strips keys starting with "_" (e.g., _comment). */
function stripComments<T>(obj: T): T {
  if (Array.isArray(obj)) {
    return obj.map(stripComments) as T;
  }
  if (obj !== null && typeof obj === "object") {
    return Object.fromEntries(
      Object.entries(obj as Record<string, unknown>)
        .filter(([key]) => !key.startsWith("_"))
        .map(([key, value]) => [key, stripComments(value)])
    ) as T;
  }
  return obj;
}

function loadPresetsConfig(): PresetsConfig {
  const cleaned = stripComments(presetsConfigRaw);
  const parsed = presetsConfigSchema.parse(cleaned);
  return parsed as PresetsConfig;
}

function loadBrandingConfig(): BrandingConfig {
  const cleaned = stripComments(brandingConfigRaw);
  const parsed = brandingConfigSchema.parse(cleaned);
  return parsed as BrandingConfig;
}

export const presetsConfig = loadPresetsConfig();
export const brandingConfig = loadBrandingConfig();
