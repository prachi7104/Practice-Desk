import { z } from "zod";
import { MEDIA_TYPES } from "./file-type";

// The name's characters are checked separately, so the person gets a reason they can act on.
export const initUploadBody = z.strictObject({
  filename: z.string().max(1000),
  mediaType: z.enum(MEDIA_TYPES),
  size: z.int().positive(),
});
/** Names the reservation only. A path, hash, type or owner in the request is refused. */
export const finalizeUploadBody = z.strictObject({ uploadId: z.uuid() });
