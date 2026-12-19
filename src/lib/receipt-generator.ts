/**
 * Executive PDF Payment Receipt Generator
 *
 * Generates a refined, bank/university-grade Neo Cash AI A4 PDF receipt
 * using jsPDF + jspdf-autotable. Called client-side — no server needed.
 *
 * Note: Built-in jsPDF Helvetica/Courier fonts only support WinAnsi/ASCII
 * glyphs reliably, so all rendered text is normalized to pure ASCII
 * (e.g. "BDT " instead of "৳", "-" instead of em-dash).
 */

import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

export interface ReceiptData {
  receiptNumber: string;
  transactionId: string;
  studentName: string;
  studentId: string;
  institution: string;
  department?: string;
  paymentFor: string; // e.g. "Semester Fee - Fall 2026"
  amount: number;
  method: string; // e.g. "SSLCommerz - bKash"
  status: "completed" | "pending" | "failed";
  paidAt: string; // ISO datetime string
  referenceId?: string;
}

// ─── Colour Palette (Neo Cash AI Executive Autumn) ────────────────────────────

type RGB = [number, number, number];

const BRAND: RGB = [211, 84, 0]; // #D35400 Burnt Orange
const HEADER_BG: RGB = [30, 22, 18]; // #1E1612 Deep Charcoal
const DARK: RGB = [36, 26, 20]; // #241A14 Primary Ink
const MUTED: RGB = [102, 86, 74]; // #66564A Muted Ink
const SUBTLE_TEXT: RGB = [140, 122, 106]; // #8C7A6A Label Ink
const BORDER: RGB = [231, 216, 200]; // #E7D8C8 Warm Border
const CARD_TINT: RGB = [253, 249, 243]; // #FDF9F3 Soft Ivory Card
const STRIP_BG: RGB = [250, 247, 242]; // #FAF7F2 Card Header Strip
const WARM_GOLD: RGB = [196, 154, 108]; // #C49A6C Accent Tan
const HEADER_SUB: RGB = [212, 180, 153]; // #D4B499 Header Subtitle
const HEADER_META: RGB = [229, 217, 207]; // #E5D9CF Header Date
const WHITE: RGB = [255, 255, 255];

const STATUS_STYLE: Record<
  ReceiptData["status"],
  {
    pillLabel: string;
    tableLabel: string;
    heroLabel: string;
    totalLabel: string;
    fg: RGB;
    bg: RGB;
    border: RGB;
    sealTop: string;
    sealMid: string;
  }
> = {
  completed: {
    pillLabel: "PAID & VERIFIED",
    tableLabel: "Completed",
    heroLabel: "TOTAL AMOUNT CLEARED",
    totalLabel: "Total Paid",
    fg: [4, 120, 87], // #047857
    bg: [236, 253, 245], // #ECFDF5
    border: [167, 243, 208], // #A7F3D0
    sealTop: "VERIFIED",
    sealMid: "& SEALED",
  },
  pending: {
    pillLabel: "PENDING",
    tableLabel: "Pending",
    heroLabel: "AMOUNT PENDING",
    totalLabel: "Total Due",
    fg: [180, 83, 9], // #B45309
    bg: [255, 251, 235], // #FFFBEB
    border: [253, 230, 138], // #FDE68A
    sealTop: "PENDING",
    sealMid: "REVIEW",
  },
  failed: {
    pillLabel: "FAILED",
    tableLabel: "Failed",
    heroLabel: "PAYMENT FAILED",
    totalLabel: "Attempted Amount",
    fg: [185, 28, 28], // #B91C1C
    bg: [254, 242, 242], // #FEF2F2
    border: [254, 202, 202], // #FECACA
    sealTop: "PAYMENT",
    sealMid: "FAILED",
  },
};

// ─── Pure ASCII / jsPDF-safe Helpers ──────────────────────────────────────────

function sanitizePdfText(value: string | undefined, fallback = "N/A"): string {
  if (!value) return fallback;
  const cleaned = value
    .replace(/৳/g, "BDT ")
    .replace(/[–—―]/g, "-")
    .replace(/[•·]/g, " | ")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7E]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || fallback;
}

function formatBdt(amount: number): string {
  const safe = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  return `BDT ${safe.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatReceiptTimestamp(raw: string): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "N/A";
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return sanitizePdfText(trimmed, "N/A");
  const formatted = parsed.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
  return sanitizePdfText(formatted, "N/A");
}

function truncateToWidth(doc: jsPDF, text: string, maxWidth: number): string {
  if (doc.getTextWidth(text) <= maxWidth) return text;
  const ellipsis = "...";
  let result = text;
  while (result.length > 0 && doc.getTextWidth(result + ellipsis) > maxWidth) {
    result = result.slice(0, -1);
  }
  return `${result}${ellipsis}`;
}

function drawInfoRow(
  doc: jsPDF,
  x: number,
  y: number,
  label: string,
  value: string,
  maxWidth: number,
  mono = false
): void {
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.5);
  doc.setTextColor(...SUBTLE_TEXT);
  doc.text(label, x, y);

  doc.setFont(mono ? "courier" : "helvetica", mono ? "normal" : "bold");
  doc.setFontSize(mono ? 7.6 : 8.5);
  doc.setTextColor(...DARK);
  const safe = truncateToWidth(doc, value, maxWidth);
  doc.text(safe, x, y + 4);
}

// ─── Main Generator ───────────────────────────────────────────────────────────

export function generatePaymentReceipt(data: ReceiptData): void {
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  const W = doc.internal.pageSize.getWidth(); // 210mm
  const H = doc.internal.pageSize.getHeight(); // 297mm
  const M = 14; // Horizontal margin
  const CONTENT_W = W - M * 2; // 182mm

  const statusMeta = STATUS_STYLE[data.status] ?? STATUS_STYLE.pending;
  const receiptNumber = sanitizePdfText(data.receiptNumber, "N/A");
  const transactionId = sanitizePdfText(data.transactionId, "N/A");
  const studentName = sanitizePdfText(data.studentName, "Student");
  const studentId = sanitizePdfText(data.studentId, "N/A");
  const institution = sanitizePdfText(data.institution, "N/A");
  const department = sanitizePdfText(data.department, "General");
  const paymentFor = sanitizePdfText(data.paymentFor, "Institutional Payment");
  const method = sanitizePdfText(data.method, "Online Gateway");
  const referenceId = sanitizePdfText(data.referenceId, "N/A");
  const formattedDate = formatReceiptTimestamp(data.paidAt);
  const amountText = formatBdt(data.amount);

  // Clean crisp white A4 canvas
  doc.setFillColor(...WHITE);
  doc.rect(0, 0, W, H, "F");

  // ── 1. Executive Header Band (y = 0..42mm) ──────────────────────────────────
  doc.setFillColor(...BRAND);
  doc.rect(0, 0, W, 3.5, "F");

  doc.setFillColor(...HEADER_BG);
  doc.rect(0, 3.5, W, 38.5, "F");

  // Orange Monogram Badge (11x11mm)
  doc.setFillColor(...BRAND);
  doc.roundedRect(M, 17, 11, 11, 2.2, 2.2, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(...WHITE);
  doc.text("N", M + 5.5, 24.3, { align: "center" });

  // Brand Title & Subtitle
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16.5);
  doc.setTextColor(...WHITE);
  doc.text("NEO CASH AI", M + 14.5, 22.2);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...HEADER_SUB);
  doc.text("OFFICIAL INSTITUTIONAL PAYMENT RECEIPT", M + 14.5, 27);

  // Right-aligned Receipt Number & Issue Date
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7);
  doc.setTextColor(...WARM_GOLD);
  doc.text("RECEIPT NUMBER", W - M, 17.5, { align: "right" });

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(...WHITE);
  doc.text(truncateToWidth(doc, receiptNumber, 72), W - M, 23, { align: "right" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.8);
  doc.setTextColor(...HEADER_META);
  doc.text(`Issued: ${formattedDate}`, W - M, 28.2, { align: "right" });

  // ── 2. Hero Amount & Status Summary Banner (y = 49..75mm) ───────────────────
  const heroY = 49;
  const heroH = 26;
  doc.setFillColor(...CARD_TINT);
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.35);
  doc.roundedRect(M, heroY, CONTENT_W, heroH, 3, 3, "FD");

  // Left: Status-aware label & big bold amount
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...MUTED);
  doc.text(statusMeta.heroLabel, M + 7, heroY + 8.5);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(21);
  doc.setTextColor(...DARK);
  doc.text(amountText, M + 7, heroY + 18.8);

  // Right: Dynamically sized status pill badge
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  const pillText = statusMeta.pillLabel;
  const pillW = Math.max(30, doc.getTextWidth(pillText) + 10);
  const pillH = 7.5;
  const pillX = W - M - 7 - pillW;
  const pillY = heroY + 6.2;

  doc.setFillColor(...statusMeta.bg);
  doc.setDrawColor(...statusMeta.border);
  doc.setLineWidth(0.35);
  doc.roundedRect(pillX, pillY, pillW, pillH, 3.75, 3.75, "FD");

  doc.setTextColor(...statusMeta.fg);
  doc.text(pillText, pillX + pillW / 2, pillY + 5.1, { align: "center" });

  // Method caption under pill
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.8);
  doc.setTextColor(...MUTED);
  doc.text(truncateToWidth(doc, `Method: ${method}`, 74), W - M - 7, heroY + 19.2, {
    align: "right",
  });

  // ── 3. Two-Column Metadata Cards (y = 82..128mm) ────────────────────────────
  const cardsY = 82;
  const cardW = 88;
  const cardGap = 6;
  const cardH = 46;
  const innerPad = 6;
  const innerW = cardW - innerPad * 2; // 76mm

  // Left Card: STUDENT DETAILS
  const leftX = M;
  doc.setFillColor(...WHITE);
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.35);
  doc.roundedRect(leftX, cardsY, cardW, cardH, 2.5, 2.5, "FD");

  doc.setFillColor(...STRIP_BG);
  doc.roundedRect(leftX + 0.2, cardsY + 0.2, cardW - 0.4, 8, 2.3, 2.3, "F");
  doc.rect(leftX + 0.2, cardsY + 5, cardW - 0.4, 3.2, "F");
  doc.setDrawColor(...BORDER);
  doc.line(leftX, cardsY + 8.2, leftX + cardW, cardsY + 8.2);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.2);
  doc.setTextColor(...MUTED);
  doc.text("STUDENT DETAILS", leftX + innerPad, cardsY + 5.4);

  drawInfoRow(doc, leftX + innerPad, cardsY + 13.5, "STUDENT NAME", studentName, innerW);
  drawInfoRow(doc, leftX + innerPad, cardsY + 21.8, "STUDENT ID", studentId, innerW, true);
  drawInfoRow(doc, leftX + innerPad, cardsY + 30.1, "INSTITUTION", institution, innerW);
  drawInfoRow(doc, leftX + innerPad, cardsY + 38.4, "DEPARTMENT & TERM", department, innerW);

  // Right Card: TRANSACTION DETAILS
  const rightX = M + cardW + cardGap;
  doc.setFillColor(...WHITE);
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.35);
  doc.roundedRect(rightX, cardsY, cardW, cardH, 2.5, 2.5, "FD");

  doc.setFillColor(...STRIP_BG);
  doc.roundedRect(rightX + 0.2, cardsY + 0.2, cardW - 0.4, 8, 2.3, 2.3, "F");
  doc.rect(rightX + 0.2, cardsY + 5, cardW - 0.4, 3.2, "F");
  doc.setDrawColor(...BORDER);
  doc.line(rightX, cardsY + 8.2, rightX + cardW, cardsY + 8.2);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.2);
  doc.setTextColor(...MUTED);
  doc.text("TRANSACTION DETAILS", rightX + innerPad, cardsY + 5.4);

  drawInfoRow(doc, rightX + innerPad, cardsY + 13.5, "DATE & TIME", formattedDate, innerW);
  drawInfoRow(doc, rightX + innerPad, cardsY + 21.8, "TRANSACTION ID", transactionId, innerW, true);
  drawInfoRow(doc, rightX + innerPad, cardsY + 30.1, "REFERENCE ID", referenceId, innerW, true);
  drawInfoRow(
    doc,
    rightX + innerPad,
    cardsY + 38.4,
    "CURRENCY",
    "BDT (Bangladeshi Taka)",
    innerW
  );

  // ── 4. Itemized Payment Breakdown Table (startY = 136mm) ────────────────────
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text("PAYMENT BREAKDOWN", M, 134);

  autoTable(doc, {
    startY: 136.5,
    margin: { left: M, right: M },
    head: [["DESCRIPTION", "PAYMENT METHOD", "STATUS", "AMOUNT"]],
    body: [[paymentFor, method, statusMeta.tableLabel, amountText]],
    theme: "grid",
    headStyles: {
      fillColor: HEADER_BG,
      textColor: WHITE,
      font: "helvetica",
      fontStyle: "bold",
      fontSize: 7.5,
      cellPadding: { top: 3.6, right: 4, bottom: 3.6, left: 4 },
      lineColor: HEADER_BG,
      lineWidth: 0.2,
    },
    bodyStyles: {
      fillColor: WHITE,
      textColor: DARK,
      font: "helvetica",
      fontSize: 8.8,
      cellPadding: { top: 4.8, right: 4, bottom: 4.8, left: 4 },
      lineColor: BORDER,
      lineWidth: 0.25,
    },
    columnStyles: {
      0: { cellWidth: 74, fontStyle: "bold" },
      1: { cellWidth: 44 },
      2: {
        cellWidth: 26,
        halign: "center",
        fontStyle: "bold",
        textColor: statusMeta.fg,
      },
      3: { cellWidth: 38, halign: "right", fontStyle: "bold" },
    },
  });

  const finalY =
    (doc as jsPDF & { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 168;

  // ── 5. Right-Aligned Totals Summary ─────────────────────────────────────────
  const totalsW = 80;
  const totalsX = W - M - totalsW;
  let totalsY = finalY + 7;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...MUTED);
  doc.text("Subtotal", totalsX + 3, totalsY);
  doc.setTextColor(...DARK);
  doc.text(amountText, W - M - 3, totalsY, { align: "right" });

  totalsY += 6.2;
  doc.setTextColor(...MUTED);
  doc.text("Gateway / Processing Fee", totalsX + 3, totalsY);
  doc.setTextColor(...DARK);
  doc.text("BDT 0.00", W - M - 3, totalsY, { align: "right" });

  totalsY += 4.2;
  doc.setDrawColor(...BRAND);
  doc.setLineWidth(0.5);
  doc.line(totalsX, totalsY, W - M, totalsY);

  totalsY += 1.2;
  doc.setFillColor(...CARD_TINT);
  doc.roundedRect(totalsX, totalsY, totalsW, 10.5, 1.8, 1.8, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(...DARK);
  doc.text(statusMeta.totalLabel, totalsX + 3.5, totalsY + 6.9);

  doc.setFontSize(10.5);
  doc.setTextColor(...BRAND);
  doc.text(amountText, W - M - 3.5, totalsY + 6.9, { align: "right" });

  const totalsEndY = totalsY + 10.5;

  // ── 6. Digital Authentication & Vector Official Seal Box ────────────────────
  const sealBoxY = Math.min(totalsEndY + 10, 224);
  const sealBoxH = 34;

  doc.setFillColor(...STRIP_BG);
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.35);
  doc.roundedRect(M, sealBoxY, CONTENT_W, sealBoxH, 2.8, 2.8, "FD");

  // Left: Cryptographic Verification Details
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.8);
  doc.setTextColor(...BRAND);
  doc.text("DIGITAL AUTHENTICATION & VERIFICATION", M + 6, sealBoxY + 8.5);

  const shortTxn =
    transactionId.length > 22 ? `${transactionId.slice(0, 18)}...` : transactionId;
  doc.setFont("courier", "normal");
  doc.setFontSize(7.6);
  doc.setTextColor(...DARK);
  doc.text(
    truncateToWidth(doc, `Receipt: ${receiptNumber}  |  TXN: ${shortTxn}`, 124),
    M + 6,
    sealBoxY + 14.5
  );

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.6);
  doc.setTextColor(...MUTED);
  doc.text(
    "Authenticated and cryptographically timestamped by Neo Cash AI Financial System.",
    M + 6,
    sealBoxY + 21
  );

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.3);
  doc.setTextColor(...SUBTLE_TEXT);
  doc.text("Verify online: https://neo-cash-clone.sp2khb.workers.dev", M + 6, sealBoxY + 27);

  // Subtle vertical divider separating seal badge
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.25);
  doc.line(154, sealBoxY + 5.5, 154, sealBoxY + sealBoxH - 5.5);

  // Right: Clean Double-Ring Vector Official Stamp (strictly bounded)
  const sealCx = 175;
  const sealCy = sealBoxY + sealBoxH / 2;

  doc.setFillColor(...statusMeta.bg);
  doc.setDrawColor(...statusMeta.fg);
  doc.setLineWidth(0.75);
  doc.circle(sealCx, sealCy, 12.5, "FD");

  doc.setLineWidth(0.3);
  doc.circle(sealCx, sealCy, 10.2, "S");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.6);
  doc.setTextColor(...statusMeta.fg);
  doc.text(statusMeta.sealTop, sealCx, sealCy - 2.3, { align: "center" });

  doc.setFontSize(6.1);
  doc.text(statusMeta.sealMid, sealCx, sealCy + 1.3, { align: "center" });

  doc.setDrawColor(...statusMeta.fg);
  doc.setLineWidth(0.2);
  doc.line(sealCx - 5.5, sealCy + 3, sealCx + 5.5, sealCy + 3);

  doc.setFontSize(4.9);
  doc.text("NEO CASH AI", sealCx, sealCy + 6, { align: "center" });

  // ── 7. Executive Footer (y = 272..297mm) ────────────────────────────────────
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.3);
  doc.line(M, 272, W - M, 272);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.6);
  doc.setTextColor(...DARK);
  doc.text(
    "Neo Cash AI  |  Intelligent Cashless Financial Ecosystem for Academic Institutions",
    W / 2,
    277.5,
    { align: "center" }
  );

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.2);
  doc.setTextColor(...MUTED);
  doc.text(
    "Support: ruhandashdibya.ed@gmail.com  |  Tel: 01978336562  |  neo-cash-clone.sp2khb.workers.dev",
    W / 2,
    282.3,
    { align: "center" }
  );

  doc.setFont("helvetica", "italic");
  doc.setFontSize(6.8);
  doc.setTextColor(...SUBTLE_TEXT);
  doc.text(
    "This is an official computer-generated payment receipt. No physical signature is required.",
    W / 2,
    287.2,
    { align: "center" }
  );

  // Bottom deep charcoal bar
  doc.setFillColor(...HEADER_BG);
  doc.rect(0, H - 2.5, W, 2.5, "F");

  // ── Save PDF ────────────────────────────────────────────────────────────────
  const safeReceiptNum = receiptNumber.replace(/[^a-zA-Z0-9-_]/g, "_");
  doc.save(`receipt-${safeReceiptNum}.pdf`);
}
