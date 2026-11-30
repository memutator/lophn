import { type PlaceJson, usePlace } from "./use-place.ts";

type JsonObject = Record<string, PlaceJson>;

/** Send an action from this app component to its conversation surface. */
export function useSurfaceAction(): (
  name: string,
  context?: JsonObject,
) => void {
  const app = (
    globalThis as {
      lophnApp?: { surfaceAction?(name: string, context?: JsonObject): void };
    }
  ).lophnApp;
  const { place } = usePlace();
  return (name, context) => {
    if (place === "component") app?.surfaceAction?.(name, context);
  };
}
