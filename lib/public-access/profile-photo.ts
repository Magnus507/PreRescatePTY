import { parseStorageObjectRef } from "@/lib/storage-deletion";

const SAFE_PHOTO_PATH = /^[a-zA-Z0-9][a-zA-Z0-9/_.,=-]{0,240}\.(?:jpg|jpeg|png|webp)$/i;

/** Resolve only our managed profile photographs; never fetch external URLs. */
export function getManagedProfilePhotoPath(value: string | null | undefined): string | null {
  const ref = parseStorageObjectRef(value);
  if (!ref || ref.bucket !== "profile-photos" || !SAFE_PHOTO_PATH.test(ref.path)
    || ref.path.split("/").some(segment => !segment || segment === "." || segment === "..")) return null;
  return ref.path;
}
