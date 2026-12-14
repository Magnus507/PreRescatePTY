import { prisma } from "@/lib/prisma";

// This is a review state, NOT an approved retention deadline or deletion job.
// The existing private durable outbox deliberately does not lease this state.
export const PAYMENT_PROOF_REVIEW_STATUS = "retention_review";

export async function recordPaymentProofForRetentionReview(path: string) {
  if (!/^payments\/[a-zA-Z0-9][a-zA-Z0-9/_.,=-]{0,280}\.(?:jpg|jpeg|png|webp)$/i.test(path) ||
      path.includes("..") || path.includes("\\") || path.includes("//")) {
    throw new Error("invalid_payment_proof_retention_path");
  }
  return prisma.storageCleanupOutbox.upsert({
    where: { objectKey: `payment-proofs:${path}` },
    update: {},
    create: {
      objectKey: `payment-proofs:${path}`,
      bucket: "payment-proofs",
      path,
      status: PAYMENT_PROOF_REVIEW_STATUS,
      actorUserId: null,
      accountId: null,
    },
  });
}
