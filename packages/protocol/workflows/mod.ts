import { WORKFLOW_ROUTES } from "./routes.ts";

export * from "./declaration.ts";
export * from "./inputs.ts";
export * from "./paths.ts";
export * from "./routes.ts";
export * from "./values.ts";

export const ROUTES = [...WORKFLOW_ROUTES] as const;
