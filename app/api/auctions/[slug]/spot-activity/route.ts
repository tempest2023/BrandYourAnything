import { getOwnedAuction } from "@/lib/auction-ownership";
import { getDatabasePrefix } from "@/lib/database-names";
import { getPublishingOwnerCredential, PublishingAuthenticationError } from "@/lib/publishing-auth";
import { MAX_SURFACE_SPOTS } from "@/lib/surface-spots";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

type Context = { params: Promise<{ slug: string }> };
const sessionPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: Request, { params }: Context) {
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return Response.json({ error: "Expected JSON." }, { status: 415 });
  }
  const body = await request.json().catch(() => null);
  if (!body || !Number.isInteger(body.spotId) || body.spotId < 1 || body.spotId > MAX_SURFACE_SPOTS
      || !["open", "try_on"].includes(body.kind) || typeof body.sessionId !== "string" || !sessionPattern.test(body.sessionId)) {
    return Response.json({ error: "Invalid spot activity." }, { status: 400 });
  }
  const { slug } = await params;
  const { data, error } = await getSupabaseAdmin().rpc(`${getDatabasePrefix()}_record_spot_activity`, {
    p_slug: slug.toLowerCase(), p_position: body.spotId, p_kind: body.kind, p_session: body.sessionId,
  });
  if (error) return Response.json({ error: "Activity unavailable." }, { status: 503 });
  return new Response(null, { status: data ? 204 : 404 });
}

export async function GET(request: Request, { params }: Context) {
  try {
    const { slug } = await params;
    const owner = await getPublishingOwnerCredential(request);
    const auction = await getOwnedAuction(slug, owner);
    if (!auction) return Response.json({ error: "Auction not found." }, { status: 404 });
    const { data, error } = await getSupabaseAdmin().rpc(`${getDatabasePrefix()}_spot_activity_counts`, { p_auction: auction.id });
    if (error) throw error;
    return Response.json({ spots: data }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof PublishingAuthenticationError) return Response.json({ error: error.message }, { status: error.status });
    return Response.json({ error: "Activity unavailable." }, { status: 503 });
  }
}
