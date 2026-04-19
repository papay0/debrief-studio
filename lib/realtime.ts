import type { PersonaId } from "@/lib/personas";

const REALTIME_MODEL = "gpt-realtime-mini";

type TavilyResult = {
  title?: string;
  url?: string;
  content?: string;
};

type TavilyResponse = {
  answer?: string;
  results?: TavilyResult[];
  error?: string;
};

function formatSearchResults(data: TavilyResponse): string {
  const parts: string[] = [];
  if (data.answer) parts.push(`Summary: ${data.answer}`);
  if (Array.isArray(data.results) && data.results.length > 0) {
    parts.push("Sources:");
    data.results.forEach((r, i) => {
      const content = (r.content ?? "").slice(0, 500).replace(/\s+/g, " ").trim();
      parts.push(`${i + 1}. ${r.title ?? "Untitled"}\n   ${r.url ?? ""}\n   ${content}`);
    });
  }
  if (parts.length === 0) return "No results found.";
  return parts.join("\n\n");
}

export type SearchResultPreview = {
  title: string;
  url: string;
  domain: string;
};

export type ToolCallbacks = {
  onToolStart?: (name: string) => void;
  onToolEnd?: (name: string) => void;
  onSearchResult?: (preview: SearchResultPreview) => void;
};

function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

async function handleServerEvent(
  raw: unknown,
  dc: RTCDataChannel,
  callbacks: ToolCallbacks,
): Promise<void> {
  if (typeof raw !== "string") return;
  let event: { type?: string; name?: string; call_id?: string; arguments?: string };
  try {
    event = JSON.parse(raw);
  } catch {
    return;
  }

  if (event.type !== "response.function_call_arguments.done") return;
  if (event.name !== "search_web" || !event.call_id) return;

  let args: { query?: string } = {};
  try {
    args = event.arguments ? JSON.parse(event.arguments) : {};
  } catch {
    args = {};
  }
  const query = (args.query ?? "").trim();
  const callId = event.call_id;

  callbacks.onToolStart?.("search_web");

  let output: string;
  if (!query) {
    output = "Tool error: empty query.";
  } else {
    try {
      const resp = await fetch("/api/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query }),
      });
      if (!resp.ok) {
        const err = await resp.text();
        output = `Search failed: ${err.slice(0, 200)}. Tell the host we couldn't search right now.`;
      } else {
        const data = (await resp.json()) as TavilyResponse;
        output = formatSearchResults(data);
        const top = data.results?.[0];
        if (top?.url && callbacks.onSearchResult) {
          callbacks.onSearchResult({
            title: top.title ?? "Untitled",
            url: top.url,
            domain: domainOf(top.url),
          });
        }
      }
    } catch (err) {
      output = `Search network error: ${err instanceof Error ? err.message : String(err)}. Tell the host we couldn't search.`;
    }
  }

  try {
    dc.send(
      JSON.stringify({
        type: "conversation.item.create",
        item: {
          type: "function_call_output",
          call_id: callId,
          output,
        },
      }),
    );
    dc.send(JSON.stringify({ type: "response.create" }));
  } catch (err) {
    console.error("[realtime] failed to send tool output", err);
  }

  callbacks.onToolEnd?.("search_web");
}

export type RealtimeHandle = {
  pc: RTCPeerConnection;
  dc: RTCDataChannel;
  remoteStream: MediaStream;
  localStream: MediaStream;
  stop: () => void;
};

export function sendImageToClaudio(handle: RealtimeHandle, dataUrl: string): boolean {
  if (handle.dc.readyState !== "open") return false;
  try {
    handle.dc.send(
      JSON.stringify({
        type: "conversation.item.create",
        item: {
          type: "message",
          role: "user",
          content: [
            {
              type: "input_image",
              image_url: dataUrl,
              detail: "auto",
            },
          ],
        },
      }),
    );
    return true;
  } catch (err) {
    console.error("[realtime] failed to send image", err);
    return false;
  }
}

export type StartOptions = {
  persona: PersonaId;
  briefing?: string;
  onToolStart?: (name: string) => void;
  onToolEnd?: (name: string) => void;
  onSearchResult?: (preview: SearchResultPreview) => void;
};

export async function startRealtimeSession(
  opts: StartOptions,
): Promise<RealtimeHandle> {
  const { persona, briefing, onToolStart, onToolEnd, onSearchResult } = opts;
  const sessionResp = await fetch("/api/realtime/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ persona }),
  });
  if (!sessionResp.ok) {
    const err = await sessionResp.text();
    throw new Error(`Session creation failed: ${err}`);
  }
  const session = await sessionResp.json();
  const clientSecret: string | undefined = session?.client_secret?.value;
  if (!clientSecret) {
    throw new Error("OpenAI session response missing client_secret");
  }

  const pc = new RTCPeerConnection();
  pc.addEventListener("connectionstatechange", () => {
    console.log("[realtime] pc state:", pc.connectionState);
  });
  pc.addEventListener("iceconnectionstatechange", () => {
    console.log("[realtime] ice state:", pc.iceConnectionState);
  });

  const dc = pc.createDataChannel("oai-events");

  const remoteStream = new MediaStream();
  pc.ontrack = (event) => {
    event.streams[0]?.getTracks().forEach((track) => remoteStream.addTrack(track));
  };

  const localStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });
  localStream.getAudioTracks().forEach((track) => pc.addTrack(track, localStream));

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);

  const sdpResp = await fetch(
    `https://api.openai.com/v1/realtime?model=${REALTIME_MODEL}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${clientSecret}`,
        "Content-Type": "application/sdp",
      },
      body: offer.sdp ?? "",
    },
  );
  if (!sdpResp.ok) {
    const err = await sdpResp.text();
    pc.close();
    localStream.getTracks().forEach((t) => t.stop());
    throw new Error(`Realtime SDP exchange failed: ${err}`);
  }
  const answerSdp = await sdpResp.text();
  await pc.setRemoteDescription({ type: "answer", sdp: answerSdp });

  dc.addEventListener("message", (event) => {
    handleServerEvent(event.data, dc, { onToolStart, onToolEnd, onSearchResult }).catch((err) => {
      console.error("[realtime] server event handler failed", err);
    });
  });

  if (briefing && briefing.trim().length > 0) {
    const text = briefing.trim();
    const send = () => {
      try {
        dc.send(
          JSON.stringify({
            type: "conversation.item.create",
            item: {
              type: "message",
              role: "user",
              content: [
                {
                  type: "input_text",
                  text: `Here's the briefing for today's segment. Wait for my first question before responding, then weave this context in as relevant.\n\n${text}`,
                },
              ],
            },
          }),
        );
      } catch (err) {
        console.error("[realtime] failed to send briefing", err);
      }
    };
    if (dc.readyState === "open") {
      send();
    } else {
      dc.addEventListener("open", send, { once: true });
    }
  }

  const stop = () => {
    try {
      dc.close();
    } catch {
      /* */
    }
    try {
      pc.close();
    } catch {
      /* */
    }
    localStream.getTracks().forEach((t) => t.stop());
    remoteStream.getTracks().forEach((t) => t.stop());
  };

  return { pc, dc, remoteStream, localStream, stop };
}
