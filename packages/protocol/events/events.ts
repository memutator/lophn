import { z } from "zod";
import { idSchema } from "../base/ids.ts";
import { atSchema, seqSchema } from "../base/values.ts";
import { actorSchema } from "../base/actor.ts";

import {
  type EventDefinition,
  eventTypeSchema,
  subjectSchema,
} from "../base/event.ts";

const envelopeFields = {
  seq: seqSchema,
  type: eventTypeSchema,
  subject: subjectSchema,
  actor: actorSchema,
  turn: idSchema("trn").nullable(),
  payload: z.object({}).catchall(z.unknown()),
  at: atSchema,
};

const eventEnvelopeBaseSchema = z.object(envelopeFields);

type EventEnvelope = z.infer<typeof eventEnvelopeBaseSchema>;

// envelope의 seq·actor·turn·at은 그대로 두고 등록 event의 type·subject·payload만 좁힌 값.
// 노출 판단 hook이 받는 값은 이 모양이다(EventVisibilityDefinition).
export type EventEnvelopeFor<D extends EventDefinition> = Omit<
  EventEnvelope,
  "type" | "subject" | "payload"
> & {
  type: D["type"];
  subject: z.output<D["subject"]>;
  payload: z.output<D["payload"]>;
};
