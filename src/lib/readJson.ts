// Læs en JSON-krop med et hårdt loft over størrelsen, FØR den parses. Bruges på de ruter, der svarer uden login
// (login, registrering, invitationstjek), så en kæmpe krop ikke koster hukommelse eller CPU. Ingen afhængigheder.

/** Kaster ved for stor eller ugyldig krop; kalderen svarer 400. */
export async function readJsonCapped<T = unknown>(req: Request, maxBytes: number): Promise<T> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > maxBytes) throw new Error("too large");
  if (!req.body) throw new Error("tom");
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error("too large");
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(size);
  let off = 0;
  for (const c of chunks) {
    buf.set(c, off);
    off += c.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(buf)) as T;
}
