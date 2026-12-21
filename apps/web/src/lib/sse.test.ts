import assert from "node:assert/strict";
import { test } from "node:test";
import { createSseParser } from "./sse.ts";

test("parses named events and joins multi-line data", () => {
  const parser = createSseParser();
  assert.deepEqual(parser.feed("event: a\ndata: 1\ndata: 2\n\ndata: x\n\n"), [
    { event: "a", data: "1\n2" },
    { event: "message", data: "x" },
  ]);
});

test("handles CRLF and CR line endings", () => {
  const parser = createSseParser();
  assert.deepEqual(parser.feed("event: a\r\ndata: 1\r\n\r\nevent: b\rdata: 2\r\r\n"), [
    { event: "a", data: "1" },
    { event: "b", data: "2" },
  ]);
});

test("joins chunks split anywhere, including inside CRLF", () => {
  const text = "event: stream_status\r\ndata: {\"a\":1}\r\n\r\n";
  for (let cut = 1; cut < text.length; cut += 1) {
    const parser = createSseParser();
    const got = [...parser.feed(text.slice(0, cut)), ...parser.feed(text.slice(cut))];
    assert.deepEqual(got, [{ event: "stream_status", data: '{"a":1}' }], `cut at ${cut}`);
  }
});

test("ignores comments and unknown fields, keeps a partial event buffered", () => {
  const parser = createSseParser();
  assert.deepEqual(parser.feed(": ping\nid: 7\nretry: 5\n"), []);
  assert.deepEqual(parser.feed("event: x\ndata:no-space\n\n"), [{ event: "x", data: "no-space" }]);
});

test("a blank line without data dispatches nothing", () => {
  assert.deepEqual(createSseParser().feed("event: a\n\n"), []);
});
