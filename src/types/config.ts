/**
 * config.ts
 *
 * TypeScript interfaces mirroring the JSON config file shapes. Paired with the
 * Zod schemas in lib/config/schema.ts that validate the shapes at runtime.
 *
 * Consumed by: lib/config/loader.ts, hooks, screens
 */

export interface BrandingConfig {
  /** Clinic display name used as the ResultsScreen eyebrow (e.g. "Wellspring Health"). */
  clinicName: string;
}

export interface PresetConfig {
  id: string;
  title: string;
  description: string;
  icon: string;
  persona_id: string;
  replica_id?: string;
}

export interface PresetsConfig {
  presets: PresetConfig[];
}
