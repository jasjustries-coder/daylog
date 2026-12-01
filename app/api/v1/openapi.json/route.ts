import { connection } from "next/server";
import { buildOpenApi } from "@/lib/agent/openapi";

/** OpenAPI 3.1 spec of the REST API, generated from the tool registry. Public: it describes the API, holds no data. */
export async function GET(request: Request) {
  await connection();
  const origin = process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin;
  return Response.json(buildOpenApi(origin.replace(/\/$/, "")), {
    headers: { "Cache-Control": "public, max-age=300" },
  });
}
