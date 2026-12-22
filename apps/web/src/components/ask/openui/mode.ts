import { createContext } from "react";

export interface ScreenMode {
  /** A small preview: the charts alone, without card or table. */
  isPreview: boolean;
  /** Lines are still arriving, so a piece without rows waits for them. */
  isWriting: boolean;
  /** A query failed, so a piece without rows says so. */
  isFailed: boolean;
  /** The one height of the charts in this place, so two side by side match. */
  height?: number;
}

export const Mode = createContext<ScreenMode>({ isPreview: false, isWriting: false, isFailed: false });
