import { inject, type InjectionKey } from "vue";
import type { Platform } from "../platform";

export const PLATFORM: InjectionKey<Platform> = Symbol("platform");

/** The platform the entrypoint provided with `app.provide(PLATFORM, …)`. */
export function usePlatform(): Platform {
  const platform = inject(PLATFORM);
  if (!platform) throw new Error("No platform provided");
  return platform;
}
