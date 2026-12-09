import "server-only";

import { z } from "zod";
import "@/lib/zod-config";
import { createPhotoUpload } from "@/lib/services/photos";
import { ok } from "@/lib/services/result";
import { defineTool } from "../registry";
import { idField } from "./shared";

export const getPhotoUploadUrl = defineTool({
  name: "get_photo_upload_url",
  title: "Get a photo upload URL",
  description:
    "Creates a one-off signed URL to upload one meal photo (never send images in a tool call). Then PUT the image " +
    "bytes to upload_url with header Content-Type set to content_type (WebP or JPEG, max 10 MB, ideally ≤ 1600 px). " +
    "The photo is attached to the meal right away and shows once the upload finishes. The URL expires in 2 hours.",
  scope: "write",
  input: z.object({
    meal_id: idField("meal"),
    content_type: z
      .enum(["image/webp", "image/jpeg"])
      .default("image/webp")
      .describe("image/webp (default) or image/jpeg."),
  }),
  example: { meal_id: "5e4d3c2b-1a09-4f8e-9d7c-6b5a4f3e2d1c", content_type: "image/jpeg" },
  handler: async (ctx, input, audit) => {
    const result = await createPhotoUpload(ctx, {
      entity_type: "meal",
      entity_id: input.meal_id,
      content_type: input.content_type,
    });
    if (!result.ok) return result;
    audit.created("photos", result.data.photo_id);
    return ok(result.data);
  },
});
