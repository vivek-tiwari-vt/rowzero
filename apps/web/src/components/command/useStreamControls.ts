import { useStream } from "@/state/stream";

/** Play, pause, replay, burst and reset of the shared stream, with the numbers the toolbar needs. */
export function useStreamControls() {
  const { state, control, start, pause, burst, reset } = useStream();
  const status = state.stream;
  const running = status?.running ?? false;
  const finished = !running && status !== null && status.total > 0 && status.position >= status.total;

  const playPause = async () => {
    if (running) await pause();
    else if (finished) {
      // Replay is an explicit request: the server's stream is used up, so it starts again from the first row.
      await reset();
      await start();
    } else await start();
  };

  return { running, finished, pending: control.pending, error: control.error, playPause, burst, reset };
}

export type StreamControls = ReturnType<typeof useStreamControls>;
