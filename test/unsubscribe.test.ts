import { env } from "cloudflare:workers";
import { afterEach, expect, it, vi } from "vitest";
import { storeInbound } from "../src/inbound";
import { bytes, call, sessionCookie } from "./helpers";

afterEach(() => vi.restoreAllMocks());

const page = async (path: string, cookie = "") =>
  (await call(path, { headers: { cookie: `${await sessionCookie()}${cookie}` } })).text();
const post = async (path: string) => call(path, { method: "POST", headers: { cookie: await sessionCookie() } });

// Header layout of a mailing-list message as Email Routing delivers it, with the real addresses replaced.
const newsletter = (dmarc: string, list = `List-Unsubscribe: <mailto:unsub-7f3a@list.example.org?subject=unsubscribe>,
 <https://list.example.org/u/7f3a9c?l=weekly>
List-Unsubscribe-Post: List-Unsubscribe=One-Click
`) =>
  storeInbound(env, bytes(`Authentication-Results: mx.cloudflare.net;
	dkim=pass header.d=example.org header.s=s1 header.b=Qm9vb2s;
	dmarc=${dmarc} header.from=example.org policy.dmarc=reject;
	spf=pass (mx.cloudflare.net: domain of bounce@list.example.org designates 192.0.2.10 as permitted sender) smtp.mailfrom=bounce@list.example.org;
X-CF-SpamH-Score: 0
From: Field Notes Weekly <news@example.org>
To: hello@${env.DOMAIN}
Subject: Five trails worth the drive
Message-ID: <${crypto.randomUUID()}@list.example.org>
${list}Content-Type: text/plain

This week's trails.
`));
const button = (id: string) => new RegExp(`action="/m/${id}/unsubscribe">\\s*<button[^>]*>\\s*Unsubscribe\\s*<`);

it("unsubscribes in one click with the POST that RFC 8058 describes", async () => {
  const id = await newsletter("pass");
  expect(await page(`/m/${id}`)).toMatch(button(id));
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 200 }));
  const res = await post(`/m/${id}/unsubscribe`);
  expect(fetch).toHaveBeenCalledOnce();
  const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
  expect(url).toBe("https://list.example.org/u/7f3a9c?l=weekly");
  expect(init.method).toBe("POST");
  expect(init.redirect).toBe("manual");
  expect(String(init.body)).toBe("List-Unsubscribe=One-Click");
  expect(new Headers(init.headers).get("content-type")).toBe("application/x-www-form-urlencoded");
  expect(new Headers(init.headers).has("cookie")).toBe(false);
  const flash = res.headers.get("set-cookie")!.match(/flash=[^;]+/)![0];
  const html = await page(`/m/${id}`, `; ${flash}`);
  expect(html).toContain("Unsubscribed from Field Notes Weekly.");
  expect(html).not.toMatch(button(id));
});

it("says so when the list doesn't confirm, and keeps the button", async () => {
  const id = await newsletter("pass");
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("nope", { status: 500 }));
  const res = await post(`/m/${id}/unsubscribe`);
  const flash = res.headers.get("set-cookie")!.match(/flash=[^;]+/)![0];
  const html = await page(`/m/${id}`, `; ${flash}`);
  expect(html).toContain("Field Notes Weekly didn&#39;t confirm the unsubscribe. Try the link in the message.");
  expect(html).toMatch(button(id));
});

it("offers no button unless the sender is verified and the list supports one click over https", async () => {
  const cases = [
    await newsletter("none"),
    await newsletter("fail"),
    await newsletter("pass", "List-Unsubscribe: <https://list.example.org/u/7f3a9c>\n"),
    await newsletter("pass", "List-Unsubscribe: <http://list.example.org/u/7f3a9c>\nList-Unsubscribe-Post: List-Unsubscribe=One-Click\n"),
  ];
  for (const id of cases) expect(await page(`/m/${id}`)).not.toContain(`/m/${id}/unsubscribe`);
  const fetch = vi.spyOn(globalThis, "fetch");
  expect((await post(`/m/${cases[0]}/unsubscribe`)).status).toBe(404);
  expect(fetch).not.toHaveBeenCalled();
});
