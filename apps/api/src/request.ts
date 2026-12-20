import type { Request } from 'express';
import { z } from 'zod';
import { ApiError } from './errors.js';

/** The id in the address. Anything that is not a UUID looks like an unknown id. */
export function idOf(req: Request): string {
  const id = z.uuid().safeParse(req.params['id']);
  if (!id.success) throw new ApiError(404, 'not_found');
  return id.data;
}
