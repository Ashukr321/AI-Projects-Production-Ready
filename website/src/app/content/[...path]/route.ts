import { getContent, readAsset } from "@/lib/content";

// Only the repo's images and visualizations are served; every other path is a 404.
export const dynamicParams = false;

export function generateStaticParams() {
  return getContent().assets.map((a) => ({ path: a.split("/") }));
}

export async function GET(_req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const asset = readAsset(path.map(decodeURIComponent).join("/"));
  if (!asset) return new Response("Not found", { status: 404 });
  return new Response(asset.body as BodyInit, {
    headers: { "Content-Type": asset.type, "Cache-Control": "public, max-age=3600" },
  });
}
