// Proxies WordPress mShots so screenshots load same-origin (avoids
// tainting the canvas, which would break recording). mShots returns
// a placeholder on the first hit for new URLs and the real screenshot
// on subsequent hits — users may need to click again if the first load
// is still generating.

export async function GET(request: Request) {
  const target = new URL(request.url).searchParams.get("url");
  if (!target) {
    return Response.json({ error: "url required" }, { status: 400 });
  }

  try {
    new URL(target);
  } catch {
    return Response.json({ error: "invalid url" }, { status: 400 });
  }

  const mshotsUrl = `https://s.wordpress.com/mshots/v1/${encodeURIComponent(
    target,
  )}?w=1600&h=2400`;

  try {
    const resp = await fetch(mshotsUrl, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 debrief-studio",
      },
      redirect: "follow",
    });

    if (!resp.ok) {
      return Response.json(
        { error: `screenshot fetch ${resp.status}` },
        { status: 502 },
      );
    }

    const buf = await resp.arrayBuffer();
    return new Response(buf, {
      headers: {
        "Content-Type": resp.headers.get("content-type") || "image/png",
        "Cache-Control": "public, max-age=60",
      },
    });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 502 },
    );
  }
}
