import { DurableObject } from "cloudflare:workers";
import { claimHeld, deleteDraft, draftInput, type DraftInput, failDraft, getMessage } from "./db";
import { SendBody, SendError, sendMail } from "./send";

// Longer than the toast with Undo stays up, so a click on it is in time.
const HOLD_MS = 12_000;
const RETRY_MS = 30_000;
const UNSURE = "cfmail couldn't confirm that this went out. It may have been sent, so check with the recipient before you send it again.";

const list = (s: string) => s.split(",").map((a) => a.trim()).filter(Boolean);
export const mailOf = (d: DraftInput) =>
  SendBody.parse({ ...d, to: list(d.to), cc: list(d.cc), bcc: list(d.bcc), attachments: d.files.map(({ id }) => ({ id })) });

// One per draft. It only keeps time: the draft's status decides whether anything is sent.
export class Outbox extends DurableObject<Env> {
  async hold(draft: string) {
    await this.ctx.storage.put("draft", draft);
    await this.ctx.storage.setAlarm(Date.now() + HOLD_MS);
  }

  async alarm() {
    const draft = await this.ctx.storage.get<string>("draft");
    if (!draft) return;
    try {
      await sendHeld(this.env, draft);
    } catch (e) {
      // An alarm that throws is only retried six times, and the message would then wait forever.
      console.error(e);
      await this.ctx.storage.setAlarm(Date.now() + RETRY_MS);
    }
  }
}

async function sendHeld(env: Env, id: string) {
  const draft = await claimHeld(env, id);
  // Alarms can run more than once. A draft already marked as sending was cut off, and may have gone out.
  if (!draft) return failDraft(env, id, UNSURE);
  try {
    const parent = draft.reply_to ? await getMessage(env, draft.reply_to) : null;
    await sendMail(env, mailOf(await draftInput(env, draft)), parent ?? undefined);
  } catch (e) {
    if (!(e instanceof SendError)) console.error(e);
    return failDraft(env, id, e instanceof SendError ? `Not sent: ${e.message}` : UNSURE);
  }
  await deleteDraft(env, id);
}
