import { OBJECT_ROUTES } from "./routes.ts";

export * from "./kinds.ts";
export * from "./owned.ts";
export * from "./routes.ts";

export const ROUTES = [...OBJECT_ROUTES] as const;
