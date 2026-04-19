export async function POST(request: Request) {
  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) {
    return Response.json(
      { error: "TAVILY_API_KEY is not set in .env.local" },
      { status: 500 },
    );
  }

  let query = "";
  try {
    const body = await request.json();
    query = typeof body?.query === "string" ? body.query.trim() : "";
  } catch {
    /* empty body */
  }
  if (!query) {
    return Response.json({ error: "query required" }, { status: 400 });
  }

  const tavilyResp = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      query,
      search_depth: "basic",
      include_answer: true,
      max_results: 5,
    }),
  });

  if (!tavilyResp.ok) {
    const text = await tavilyResp.text();
    return Response.json({ error: text }, { status: tavilyResp.status });
  }

  const data = await tavilyResp.json();
  return Response.json(data);
}
