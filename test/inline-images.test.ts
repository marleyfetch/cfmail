import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { storeInbound } from "../src/inbound";
import { bytes, call, sessionCookie } from "./helpers";

const page = async (path: string) => (await call(path, { headers: { cookie: await sessionCookie() } })).text();

// Gmail's layout for a pasted image, with the address replaced and the photo swapped for a 1x1 PNG.
const pasted = () =>
  storeInbound(env, bytes(`From: Ana Petrosyan <ana@example.org>
To: hello@${env.DOMAIN}
Subject: with image
Message-ID: <${crypto.randomUUID()}@mail.gmail.com>
Content-Type: multipart/related; boundary="000000000000c1e8fb064a1b2c3d"

--000000000000c1e8fb064a1b2c3d
Content-Type: multipart/alternative; boundary="000000000000c1e8fa064a1b2c3c"

--000000000000c1e8fa064a1b2c3c
Content-Type: text/plain; charset="UTF-8"

[image: FB_IMG_1796977110734.jpg]

--000000000000c1e8fa064a1b2c3c
Content-Type: text/html; charset="UTF-8"

<div dir="ltr"><img src="cid:ii_mxpsvoch0" alt="FB_IMG_1796977110734.jpg" width="473" height="542"><br><img src="cid:not-in-this-message"><img src="cid:50%off"><img src="cid:%ff"><br></div>

--000000000000c1e8fa064a1b2c3c--
--000000000000c1e8fb064a1b2c3d
Content-Type: image/png; name="FB_IMG_1796977110734.jpg"
Content-Disposition: inline; filename="FB_IMG_1796977110734.jpg"
Content-Transfer-Encoding: base64
X-Attachment-Id: ii_mxpsvoch0
Content-ID: <ii_mxpsvoch0>

iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==
--000000000000c1e8fb064a1b2c3d--
`));

it("shows images sent inside the message, without asking", async () => {
  const html = await page(`/m/${await pasted()}`);
  expect(html).toContain(
    "src=&quot;data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==&quot;",
  );
  expect(html).not.toContain("cid:ii_mxpsvoch0");
  expect(html).toContain("cid:not-in-this-message");
  expect(html).toContain("cid:50%off");
  expect(html).not.toContain("Remote images are hidden");
});
