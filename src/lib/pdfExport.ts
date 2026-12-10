import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { ExamAttemptSummary } from '../../shared/types.ts';

function toAsciiSafe(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

export function exportExamResultsToPdf(
  examTitle: string,
  subject: string,
  attempts: ExamAttemptSummary[]
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 297, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(15);
  doc.text('SMART EXAM PRO - BAO CAO KET QUA KIEM TRA', 14, 11);
  doc.setFontSize(10);
  doc.text(
    `Bai thi: ${toAsciiSafe(examTitle)}  |  Mon: ${toAsciiSafe(subject)}  |  Ngay xuat: ${new Date().toLocaleDateString('vi-VN')}`,
    14,
    18
  );

  const statusText = (s: string) => {
    if (s === 'SUBMITTED') return 'Da nop';
    if (s === 'AUTO_SUBMITTED') return 'Tu dong nop';
    if (s === 'LOCKED') return 'Bi khoa';
    return 'Dang lam';
  };

  const rows = attempts.map((a, idx) => [
    String(idx + 1),
    toAsciiSafe(a.studentUsername || ''),
    toAsciiSafe(a.studentName || ''),
    toAsciiSafe(a.className || '-'),
    statusText(a.status),
    a.score !== null ? `${a.score.toFixed(2)} / 10` : '-',
    a.correctCount !== null ? `${a.correctCount}/${a.totalQuestions}` : '-',
    `${a.tabSwitchCount + a.blurCount}`,
    a.submittedAt ? new Date(a.submittedAt).toLocaleString('vi-VN') : '-',
  ]);

  autoTable(doc, {
    startY: 30,
    head: [['STT', 'Tai khoan', 'Ho va ten', 'Lop', 'Trang thai', 'Diem', 'So cau dung', 'Canh bao', 'Thoi gian nop']],
    body: rows,
    styles: { fontSize: 9, cellPadding: 3 },
    headStyles: { fillColor: [30, 58, 138], textColor: 255 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  doc.save(`ket_qua_${toAsciiSafe(examTitle).replace(/\s+/g, '_').toLowerCase()}.pdf`);
}
