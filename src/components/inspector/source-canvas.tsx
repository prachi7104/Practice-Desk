"use client";

import { Minus, Plus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { View } from "@/lib/documents/place";

const zoomLevels = [
  { scale: 75, width: "w-[66%]" },
  { scale: 100, width: "w-[88%]" },
  { scale: 125, width: "w-[110%]" },
  { scale: 150, width: "w-[132%]" },
  { scale: 175, width: "w-[154%]" },
  { scale: 200, width: "w-[176%]" },
] as const;

export function SourceCanvas({ url, alt, width, height, view }: {
  url: string; alt: string; width: number; height: number; view: View;
}) {
  const [level, setLevel] = useState(1);
  const [loadFailed, setLoadFailed] = useState(false);
  const zoom = zoomLevels[level]!;
  const { at } = view;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-lg font-bold">Original document</h2>
        <div className="flex items-center gap-1 text-sm" aria-label="Document zoom">
          <Button type="button" variant="ghost" size="icon" aria-label="Zoom out" onClick={() => setLevel(level - 1)} disabled={!level}>
            <Minus aria-hidden />
          </Button>
          <output aria-label="Current zoom" className="w-12 text-center">{zoom.scale}%</output>
          <Button type="button" variant="ghost" size="icon" aria-label="Zoom in" onClick={() => setLevel(level + 1)} disabled={level === zoomLevels.length - 1}>
            <Plus aria-hidden />
          </Button>
        </div>
      </div>
      {loadFailed ? (
        <p role="alert" className="rounded-lg bg-white p-4 text-sm">The page preview could not be loaded. Reload the page or use Open original.</p>
      ) : (
        <div aria-label="Scrollable document preview" role="region" tabIndex={0}
          className="max-h-[66vh] min-w-0 overflow-auto rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--pd-focus)]">
          <div className={"relative mx-auto overflow-hidden rounded-md bg-white " + zoom.width}>
            {/* This authenticated image is already drawn at a useful resolution by the existing page endpoint. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt={alt} width={Math.max(1, Math.round(width))} height={Math.max(1, Math.round(height))}
              className="block h-auto w-full" onError={() => setLoadFailed(true)} />
            {at && (
              <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true" className="pointer-events-none absolute inset-0 size-full">
                <rect x={at[0]} y={at[1]} width={at[2]} height={at[3]} fill="var(--pd-warning)" fillOpacity={0.48}
                  stroke="var(--pd-warning-highlight-border)" strokeWidth={2} strokeDasharray={view.approx ? "6 4" : undefined} vectorEffect="non-scaling-stroke" />
              </svg>
            )}
          </div>
        </div>
      )}
    </>
  );
}
