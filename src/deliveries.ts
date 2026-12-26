import { z } from "zod";
import { recordDelivery } from "./db";

const RETRY_SECONDS = 30;

const reason = z.object({ reason: z.string().optional(), detail: z.string().optional() }).optional();
const DeliveryEvent = z.object({
  type: z
    .templateLiteral(["cf.email.sending.message.", z.enum(["deferred", "delivered", "complained", "bounced", "failed", "rejected"])])
    .transform((t) => t.slice(t.lastIndexOf(".") + 1)),
  payload: z.object({ messageId: z.string(), recipient: z.string(), bounce: reason, rejection: reason, failure: reason }),
  metadata: z.object({ eventTimestamp: z.iso.datetime() }),
});

export async function storeDeliveries(env: Env, batch: MessageBatch) {
  for (const message of batch.messages) {
    const event = DeliveryEvent.safeParse(message.body);
    if (!event.success) {
      console.error("Unreadable delivery event", event.error.issues);
      message.ack();
      continue;
    }
    const { type, payload, metadata } = event.data;
    const why = payload.bounce ?? payload.rejection ?? payload.failure;
    const known = await recordDelivery(env, {
      messageId: payload.messageId,
      recipient: payload.recipient,
      status: type,
      detail: why?.detail ?? why?.reason ?? null,
      at: Date.parse(metadata.eventTimestamp),
    });
    if (known) message.ack();
    else {
      // The report can beat the copy into Sent. Mail another app sent from this domain never matches, and is dropped after the retries.
      console.warn("Delivery event for an unknown message", payload.messageId);
      message.retry({ delaySeconds: RETRY_SECONDS });
    }
  }
}
