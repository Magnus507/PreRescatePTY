import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole, ORDER_REVIEW_ROLES } from "@/lib/rbac";
import { getAuditRequestId, writeAuditLog } from "@/lib/audit";
import { canSubmitManualProof } from "@/lib/order-status";

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(ORDER_REVIEW_ROLES);
  if (!auth.authorized) return auth.response;

  const { id } = await context.params;
  try {
    const updated = await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({ where: { id } });
      if (!order) throw new Error("ORDER_NOT_FOUND");
      if (!canSubmitManualProof(order) || !["pending", "processing"].includes(order.orderStatus) || order.adminReviewStatus !== "pending") {
        throw new Error("ORDER_PROOF_STATE_CONFLICT");
      }

      const changed = await tx.order.update({
        // Match the exact state observed, including version timestamp, so a
        // concurrent approval, rejection or receipt replacement cannot be undone.
        where: {
          id, provider: "manual", paymentStatus: order.paymentStatus,
          orderStatus: order.orderStatus, adminReviewStatus: order.adminReviewStatus,
          updatedAt: order.updatedAt,
        },
        data: {
          paymentProofUrl: null,
          manualPaymentReference: null,
          paymentStatus: "pending",
          adminReviewStatus: "pending",
          adminReviewNotes: null,
          orderStatus: "pending",
          adminReviewedAt: null,
          adminReviewedById: null,
        },
      });
      await writeAuditLog(tx, {
        accountId: auth.session.user.accountId,
        actorUserId: auth.session.user.id,
        entityType: "Order",
        entityId: id,
        action: "payment_proof_removed",
        requestId: getAuditRequestId(req),
        before: {
          proofAttached: Boolean(order.paymentProofUrl),
          manualReferenceAttached: Boolean(order.manualPaymentReference),
          paymentStatus: order.paymentStatus,
          adminReviewStatus: order.adminReviewStatus,
          orderStatus: order.orderStatus,
        },
        after: {
          proofAttached: false,
          manualReferenceAttached: false,
          paymentStatus: changed.paymentStatus,
          adminReviewStatus: changed.adminReviewStatus,
          orderStatus: changed.orderStatus,
        },
      });
      return changed;
    });
    return NextResponse.json({ order: updated });
  } catch (error) {
    if (error instanceof Error && error.message === "ORDER_NOT_FOUND") {
      return NextResponse.json({ error: "Orden no encontrada" }, { status: 404 });
    }
    if ((error instanceof Error && error.message === "ORDER_PROOF_STATE_CONFLICT") || (error as { code?: string }).code === "P2025") {
      return NextResponse.json({ error: "No se puede retirar el comprobante de un pedido finalizado o modificado. Actualiza el panel." }, { status: 409 });
    }
    console.error("[admin/orders/:id/payment-proof] Delete failed");
    return NextResponse.json({ error: "No se pudo retirar el comprobante." }, { status: 500 });
  }
}
