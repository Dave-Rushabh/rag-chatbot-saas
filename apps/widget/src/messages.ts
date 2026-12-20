/** Messages that the chat iframe may send to the loader. Nothing else is accepted. */
export type FrameMessage = { v: 1; type: 'ready' } | { v: 1; type: 'resize'; height: number };

export const MIN_HEIGHT = 80;
export const MAX_HEIGHT = 720;

/**
 * Returns the message when it has exactly a known shape, otherwise null.
 * Written by hand because the loader has no runtime dependencies.
 */
export function parseFrameMessage(data: unknown): FrameMessage | null {
  if (typeof data !== 'object' || data === null) return null;
  const message = data as Record<string, unknown>;
  if (message['v'] !== 1) return null;
  const fields = Object.keys(message).length;

  if (message['type'] === 'ready' && fields === 2) return { v: 1, type: 'ready' };

  const height = message['height'];
  if (
    message['type'] === 'resize' &&
    fields === 3 &&
    typeof height === 'number' &&
    Number.isInteger(height) &&
    height >= MIN_HEIGHT &&
    height <= MAX_HEIGHT
  ) {
    return { v: 1, type: 'resize', height };
  }
  return null;
}
