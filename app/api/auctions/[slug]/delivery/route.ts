import sharp from "sharp";

import { getDatabasePrefix } from "@/lib/database-names";
import { type Delivery, MAX_DELIVERY_UPLOAD } from "@/lib/delivery";
import { getManagerCredential, PublishingAuthenticationError, requireUser } from "@/lib/publishing-auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export const runtime = "nodejs";

type Context = { params: Promise<{ slug: string }> };
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

class InputError extends Error {
  constructor(readonly status: number, code: string) { super(code); }
}

async function identity(request: Request, slug: string) {
  const user = request.headers.has("authorization") ? await requireUser(request) : null;
  const manager = request.headers.has("x-auction-manager-key") ? getManagerCredential(request) : null;
  if (!user && !manager) throw new InputError(401, "access");
  return {
    p_slug: slug.toLowerCase(),
    p_user: user?.id ?? null,
    p_email: user?.email_confirmed_at ? user.email?.trim().toLowerCase() ?? null : null,
    p_hashes: manager?.managerKeyHashCandidates ?? [],
  };
}

function failure(error: unknown) {
  if (error instanceof PublishingAuthenticationError) return Response.json({ error: "access" }, { status: 401, headers });
  if (error instanceof InputError) return Response.json({ error: error.message }, { status: error.status, headers });
  console.error("Delivery request failed", error instanceof Error ? error.name : "database error");
  return Response.json({ error: "unavailable" }, { status: 503, headers });
}

function queryInteger(params: URLSearchParams, key: string, minimum: number) {
  const raw = params.get(key);
  if (!raw || !/^\d{1,9}$/.test(raw) || Number(raw) < minimum) throw new InputError(400, "invalid");
  return Number(raw);
}

async function call(name: "list" | "media" | "update", args: Record<string, unknown>) {
  const query = getSupabaseAdmin().rpc(`${getDatabasePrefix()}_delivery_${name}`, args);
  const { data, error } = await (name === "list"
    ? query.select("position,title,spot_name,brand,total,deposit,seller,buyer,revision,has_artwork,approved_at,has_photo,received_at")
    : query);
  if (error) throw error;
  return data;
}

export async function GET(request: Request, context: Context) {
  try {
    const args = await identity(request, (await context.params).slug);
    const params = new URL(request.url).searchParams;
    if (params.has("media")) {
      const kind = params.get("media");
      if (kind !== "artwork" && kind !== "photo") throw new InputError(400, "invalid");
      const data = await call("media", { ...args, p_kind: kind, p_position: queryInteger(params, "spot", 1), p_revision: queryInteger(params, "revision", 0) });
      if (!data) throw new InputError(404, "missing");
      return new Response(Buffer.from(data, "base64"), { headers: { ...headers, "Content-Type": "image/webp" } });
    }
    const rows: Delivery[] = await call("list", args);
    if (!rows.length) throw new InputError(404, "missing");
    return Response.json({ deliveries: rows }, { headers });
  } catch (error) { return failure(error); }
}

async function readImage(request: Request) {
  if (Number(request.headers.get("content-length")) > MAX_DELIVERY_UPLOAD) throw new InputError(413, "tooLarge");
  const types = { "image/jpeg": "jpeg", "image/png": "png", "image/webp": "webp" } as const;
  const type = request.headers.get("content-type") as keyof typeof types;
  if (!Object.hasOwn(types, type) || !request.body) throw new InputError(415, "imageType");

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.length;
    if (size > MAX_DELIVERY_UPLOAD) { await reader.cancel(); throw new InputError(413, "tooLarge"); }
    chunks.push(chunk.value);
  }
  try {
    const image = sharp(Buffer.concat(chunks), { limitInputPixels: 24_000_000, failOn: "warning" });
    if ((await image.metadata()).format !== types[type]) throw new Error("format");
    const bytes = await image.autoOrient().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
    if (bytes.length > 1048576) throw new InputError(413, "tooLarge");
    return bytes.toString("base64");
  } catch (error) {
    if (error instanceof InputError) throw error;
    throw new InputError(415, "imageType");
  }
}

export async function POST(request: Request, context: Context) {
  try {
    const args = await identity(request, (await context.params).slug);
    const params = new URL(request.url).searchParams;
    const action = params.get("action");
    if (!action || !["artwork", "approve", "photo", "receive"].includes(action)) throw new InputError(400, "invalid");
    const position = queryInteger(params, "spot", 1);
    const revision = queryInteger(params, "revision", 0);
    let image = null;
    if (action === "artwork" || action === "photo") {
      // Avoid decoding untrusted pixels for unauthorized participants. SQL checks again at commit.
      const rows: Delivery[] = await call("list", args);
      const row = rows.find((entry) => entry.position === position);
      if (!row) throw new InputError(404, "missing");
      if (!(action === "artwork" ? row.buyer : row.seller)) throw new InputError(403, "forbidden");
      image = await readImage(request);
    }
    const result = await call("update", { ...args, p_position: position, p_revision: revision, p_action: action, p_image: image });
    if (result !== "ok") throw new InputError(result === "missing" ? 404 : result === "forbidden" ? 403 : 409, result);
    return Response.json({ ok: true }, { headers });
  } catch (error) { return failure(error); }
}
