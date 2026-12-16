import { env } from "cloudflare:workers";
import { afterEach, expect, it, vi } from "vitest";
import { storeInbound } from "../src/inbound";
import { bytes, call, sessionCookie } from "./helpers";

afterEach(() => vi.restoreAllMocks());

const page = async (path: string) => (await call(path, { headers: { cookie: await sessionCookie() } })).text();
const decode = (html: string) => html.replaceAll("&amp;", "&").replaceAll("&quot;", '"');
const newsletter = (dmarc: string, from = "Trail Digest <digest@example.org>") =>
  storeInbound(env, bytes(`Authentication-Results: mx.cloudflare.net;
	dkim=pass header.d=example.org header.s=s1 header.b=Qm9vb2s;
	dmarc=${dmarc} header.from=example.org policy.dmarc=reject;
From: ${from}
To: hello@${env.DOMAIN}
Subject: Winter routes
Message-ID: <${crypto.randomUUID()}@example.org>
Content-Type: text/html

<p style="background:url('https://cdn.example.org/bg.png')"><img src="https://cdn.example.org/map.png?w=600&amp;h=400"><img src=data:image/gif;base64,R0lGOD></p>
`));
const proxied = (html: string) => [...decode(html).matchAll(/\/img\/[^"'\s)>]+/g)].map((m) => m[0]);

it("loads images through cfmail when asked, so the sender never sees your address", async () => {
  const id = await newsletter("none");
  const html = decode(await page(`/m/${id}?images=1`));
  expect(html).not.toMatch(/src="https:\/\/cdn/);
  expect(html).not.toContain("url('https://cdn");
  const urls = proxied(html);
  expect(urls).toHaveLength(2);
  expect(html).toContain("src=data:image/gif;base64,R0lGOD");

  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("PNG", { headers: { "content-type": "image/png" } }));
  const map = urls.find((u) => u.includes("map.png"))!;
  const res = await call(map);
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe("image/png");
  expect(await res.text()).toBe("PNG");
  const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
  expect(url).toBe("https://cdn.example.org/map.png?w=600&h=400");
  expect(new Headers(init?.headers).has("cookie")).toBe(false);
});

it("refuses to fetch anything it didn't sign, and anything that isn't an image", async () => {
  const id = await newsletter("none");
  const [url] = proxied(await page(`/m/${id}?images=1`));
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("<script>", { headers: { "content-type": "text/html" } }));
  const forged = url.replace(/u=[^&]+/, `u=${encodeURIComponent("https://internal.example/admin")}`);
  expect((await call(forged)).status).toBe(403);
  expect(fetch).not.toHaveBeenCalled();
  expect((await call(url)).status).toBe(415);
});

it("always shows images from a sender you trust, once they're verified", async () => {
  const first = await newsletter("pass");
  expect(await page(`/m/${first}?images=1`)).toMatch(new RegExp(`action="/m/${first}/images">\\s*<button[^>]*>\\s*Always show images from digest@example.org`));
  await call(`/m/${first}/images`, { method: "POST", headers: { cookie: await sessionCookie() } });
  expect(proxied(await page(`/m/${await newsletter("pass")}`))).toHaveLength(2);
  expect(proxied(await page(`/m/${await newsletter("none")}`))).toHaveLength(0);
});
