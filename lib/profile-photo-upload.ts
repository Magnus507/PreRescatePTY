import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { optimizeAndUploadImage } from "@/lib/storage-utils";
import { cleanupUploadedObjectOrRecordOrphan } from "@/lib/storage-cleanup-outbox";

/** Persist a validated image for an authenticated user. Both upload routes use the same ownership and concurrency checks. */
export async function persistProfilePhoto(userId: string, requestedProfileId: string, buffer: Buffer) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { accountId: true },
  });
  if (!user?.accountId) {
    return NextResponse.json({ error: "Cuenta no disponible" }, { status: 400 });
  }

  let targetProfileId = requestedProfileId;
  let previousPhotoUrl: string | null = null;

  if (requestedProfileId) {
    const profile = await prisma.profile.findUnique({
      where: { id: requestedProfileId },
      select: { id: true, accountId: true, photoUrl: true },
    });

    if (!profile || profile.accountId !== user.accountId) {
      return NextResponse.json(
        { error: "No autorizado para modificar este perfil" },
        { status: 403 }
      );
    }

    previousPhotoUrl = profile.photoUrl;
  } else {
    const profile = await prisma.profile.findUnique({
      where: { userId },
      select: { id: true, accountId: true, photoUrl: true },
    });

    if (profile && profile.accountId !== user.accountId) {
      return NextResponse.json(
        { error: "No autorizado para modificar este perfil" },
        { status: 403 }
      );
    }

    if (profile) {
      targetProfileId = profile.id;
      previousPhotoUrl = profile.photoUrl;
    }
  }

  const path = `${userId}/profile_${randomUUID()}`;
  const publicUrl = await optimizeAndUploadImage(
    buffer,
    "profile-photos",
    path,
    { width: 400, height: 400, quality: 80 }
  );

  // A unique object name plus compare-and-set prevents simultaneous uploads
  // from replacing each other's reference or deleting the winning object.
  const conflict = async () => {
    await cleanupUploadedObjectOrRecordOrphan(publicUrl, {
      actorUserId: userId,
      accountId: user.accountId,
    }).catch(() => null);
    return NextResponse.json(
      { error: "El perfil cambió durante la carga. Actualiza e inténtalo nuevamente." },
      { status: 409 }
    );
  };

  if (targetProfileId) {
    const updated = await prisma.profile.updateMany({
      where: { id: targetProfileId, accountId: user.accountId, photoUrl: previousPhotoUrl },
      data: { photoUrl: publicUrl },
    });
    if (updated.count !== 1) return conflict();
  } else {
    try {
      // Do not overwrite a profile created concurrently by another request.
      const created = await prisma.profile.create({
        data: {
          userId,
          accountId: user.accountId,
          photoUrl: publicUrl,
          firstName: "",
          lastName: "",
          bloodType: "Pendiente",
        },
        select: { id: true },
      });
      targetProfileId = created.id;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return conflict();
      }
      // An indeterminate database failure may have committed. Do not delete
      // an object that could now be referenced; reconcile it separately.
      throw error;
    }
  }

  if (previousPhotoUrl && previousPhotoUrl !== publicUrl) {
    await cleanupUploadedObjectOrRecordOrphan(previousPhotoUrl, {
      actorUserId: userId,
      accountId: user.accountId,
    }).catch(() => null);
  }

  const url = publicUrl.includes("?")
    ? `${publicUrl}&_t=${Date.now()}`
    : `${publicUrl}?_t=${Date.now()}`;

  return NextResponse.json({ url, profileId: targetProfileId });
}
