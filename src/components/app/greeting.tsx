"use client";

import { useSyncExternalStore } from "react";

const noChange = () => () => {};

/** Greets by the reader's own clock. The server renders a neutral greeting, since it cannot know the reader's time zone. */
export function Greeting() {
  return useSyncExternalStore(noChange, () => {
    const hour = new Date().getHours();
    return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  }, () => "Welcome back");
}
