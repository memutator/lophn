import { z } from "zod";

export const sideChatKindSchema = z.enum(["side", "btw"]);
export type SideChatKind = z.infer<typeof sideChatKindSchema>;
