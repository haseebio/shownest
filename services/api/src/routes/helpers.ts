import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { z } from "zod";
import { HttpError } from "../middleware/errors.js";

export function wrap(
  fn: (req: Request, res: Response) => Promise<void>,
): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };
}

export function parse<T extends z.ZodTypeAny>(
  schema: T,
  input: unknown,
): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    const flat = result.error.flatten();
    const details = Object.keys(flat.fieldErrors).length
      ? flat.fieldErrors
      : { _form: flat.formErrors };
    throw new HttpError(400, "validation_error", "Invalid request", details);
  }
  return result.data;
}
