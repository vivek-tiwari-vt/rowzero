export interface SseMessage {
  event: string;
  data: string;
}

/** Incremental `text/event-stream` parser: feed it decoded text chunks, get complete messages back. */
export function createSseParser() {
  let buffer = "";
  let event = "";
  let data: string[] = [];

  function line(text: string, out: SseMessage[]) {
    if (text === "") {
      if (data.length > 0) out.push({ event: event || "message", data: data.join("\n") });
      event = "";
      data = [];
      return;
    }
    if (text.startsWith(":")) return;
    const colon = text.indexOf(":");
    const field = colon === -1 ? text : text.slice(0, colon);
    let value = colon === -1 ? "" : text.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") event = value;
    else if (field === "data") data.push(value);
  }

  return {
    feed(chunk: string): SseMessage[] {
      buffer += chunk;
      // A trailing CR may be the first half of a CRLF split across chunks, so it stays buffered.
      const lines = buffer.split(/\r\n|\r(?!$)|\n/);
      buffer = lines.pop() ?? "";
      const out: SseMessage[] = [];
      for (const text of lines) line(text, out);
      return out;
    },
  };
}
