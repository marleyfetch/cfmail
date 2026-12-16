const enc = (s: string) => new TextEncoder().encode(s);
const key = (secret: string) =>
  crypto.subtle.importKey("raw", enc(`images:${secret}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
const b64url = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (ch) => ch.charCodeAt(0));

// ponytail: a regex, not a parser. It catches src=, background= and CSS url(); anything else (srcset) stays blocked by the frame's CSP.
const REMOTE = /((?:src|background)\s*=\s*["']?|url\(\s*["']?)(https?:\/\/[^"'\s)>]+)/gi;

export async function proxyImages(html: string, secret: string, origin: string) {
  const k = await key(secret);
  const proxied = new Map<string, string>();
  for (const [, , raw] of html.matchAll(REMOTE)) {
    if (proxied.has(raw)) continue;
    const url = raw.replaceAll("&amp;", "&");
    proxied.set(raw, `${origin}/img/${b64url(await crypto.subtle.sign("HMAC", k, enc(url)))}?u=${encodeURIComponent(url)}`);
  }
  return html.replace(REMOTE, (_, before: string, raw: string) => before + proxied.get(raw));
}

export async function fetchImage(secret: string, signature: string, url: string) {
  const valid = await crypto.subtle.verify("HMAC", await key(secret), unb64url(signature), enc(url)).catch(() => false);
  if (!valid || !/^https?:\/\//.test(url)) return new Response("This image link isn't one cfmail made.", { status: 403 });
  const res = await fetch(url, { cf: { cacheEverything: true, cacheTtl: 86400 } }).catch(() => null);
  const type = res?.headers.get("content-type") ?? "";
  if (!res?.ok) return new Response(null, { status: 502 });
  if (!type.startsWith("image/")) return new Response(null, { status: 415 });
  return new Response(res.body, {
    headers: {
      "content-type": type,
      "cache-control": "private, max-age=86400",
      "content-security-policy": "default-src 'none'; sandbox",
      "x-content-type-options": "nosniff",
      "cross-origin-resource-policy": "cross-origin",
    },
  });
}
