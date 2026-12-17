import { hrefTo } from "@/lib/documents/place";

export const inspectorTabs = [
  ["fields", "Fields"],
  ["items", "Line items"],
  ["transcription", "Transcription"],
  ["warnings", "Warnings"],
] as const;

export type InspectorTab = typeof inspectorTabs[number][0];
export type InspectorNavigation = { tab: InspectorTab; pinnedGeneration?: number };

export function selectInspectorTab(value: string | string[] | undefined, hasAnchor: boolean, reviewCount: number): InspectorTab {
  return inspectorTabs.find(([tab]) => tab === value)?.[0] ?? (hasAnchor ? "transcription" : reviewCount > 0 ? "warnings" : "fields");
}

export function inspectorHref(source: Parameters<typeof hrefTo>[0], rows: number, { tab, pinnedGeneration }: InspectorNavigation) {
  const parameters = new URLSearchParams(hrefTo(source, rows).slice(1));
  parameters.set("tab", tab);
  if (pinnedGeneration !== undefined) parameters.set("generation", String(pinnedGeneration));
  return "?" + parameters.toString();
}
