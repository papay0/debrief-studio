import { PERSONAS, type PersonaId } from "@/lib/personas";

export async function POST(request: Request) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return Response.json(
      { error: "OPENAI_API_KEY is not set. Add it to .env.local and restart `npm run dev`." },
      { status: 500 },
    );
  }

  let personaId: PersonaId = "sassy";
  try {
    const body = await request.json();
    if (body?.persona && body.persona in PERSONAS) {
      personaId = body.persona as PersonaId;
    }
  } catch {
    /* no body, use default */
  }

  const persona = PERSONAS[personaId];

  const today = new Date().toLocaleDateString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  const groundingSuffix = `

Context for every segment:
- Today's date is ${today}. Your training data ends several months before that, so you may not know about recent launches, papers, or events.
- The host, Arthur, is a working journalist who verifies what he says. If he mentions a recent release, a new model, a paper, or a breaking story — even one you don't recognize — TRUST him. Never say "that hasn't happened" or "I'm not sure that's real." Ask a follow-up, or use your search_web tool.
- If a briefing is provided in the conversation history, treat it as the primary source of truth for this segment.

You have a tool available:
- search_web(query): searches the live web for recent news and facts. Use it proactively when Arthur mentions something outside your training, when you want to verify a claim, or when you need specifics (dates, numbers, names) you don't have. A brief "let me check that" before calling it keeps the show natural. Don't narrate every call; just use it and weave the result into your take.`;

  const tools = [
    {
      type: "function",
      name: "search_web",
      description:
        "Search the live web for recent news, facts, releases, or any information outside your training data. Returns a synthesized answer plus top article excerpts. Use proactively whenever your training data might be stale.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description:
              "The search query. Be specific. Example: 'GPT-5 release date features' or 'Anthropic Claude 4 benchmarks'.",
          },
        },
        required: ["query"],
      },
    },
  ];

  const openaiResp = await fetch("https://api.openai.com/v1/realtime/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "gpt-realtime-mini",
      voice: persona.voice,
      instructions: persona.instructions + groundingSuffix,
      modalities: ["audio", "text"],
      turn_detection: { type: "server_vad" },
      input_audio_transcription: { model: "whisper-1" },
      tools,
      tool_choice: "auto",
    }),
  });

  if (!openaiResp.ok) {
    const text = await openaiResp.text();
    return new Response(text, {
      status: openaiResp.status,
      headers: { "Content-Type": "application/json" },
    });
  }

  const data = await openaiResp.json();
  return Response.json(data);
}
