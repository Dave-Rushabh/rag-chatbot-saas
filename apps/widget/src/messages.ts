/** Messages that the chat iframe may send to the loader. Nothing else is accepted. */
export type FrameMessage =
  { v: 1; type: 'ready' } | { v: 1; type: 'resize'; width: number; height: number };

/** The chat can never cover the customer's whole page. */
export const MIN_SIZE = 48;
export const MAX_WIDTH = 420;
export const MAX_HEIGHT = 720;

const isSize = (value: unknown, max: number): value is number =>
  Number.isInteger(value) && (value as number) >= MIN_SIZE && (value as number) <= max;

/**
 * Returns the message when it has exactly a known shape, otherwise null.
 * Written by hand because the loader has no runtime dependencies.
 */
export function parseFrameMessage(data: unknown): FrameMessage | null {
  if (typeof data !== 'object' || data === null) return null;
  const { v, type, width, height, ...others } = data as Record<string, unknown>;
  if (v !== 1 || Object.keys(others).length > 0) return null;
  if (type === 'ready' && width === undefined && height === undefined) return { v, type };
  if (type === 'resize' && isSize(width, MAX_WIDTH) && isSize(height, MAX_HEIGHT)) {
    return { v, type, width, height };
  }
  return null;
}
