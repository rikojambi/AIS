import { and, eq } from 'drizzle-orm';
import ExcelJS from 'exceljs';
import {
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import PDFDocument from 'pdfkit';
import { assessments, schools } from '@ais/schema';
import { db } from '../../db/client.js';
import { notFound } from '../../errors.js';
import {
  classAnalytics,
  learningObjectiveAnalytics,
  overview,
  pretestPosttest,
  resolveFilters,
  resultRows,
} from '../analytics/service.js';
import { listItemAnalyses, reliabilityHistory, remedialRecommendations } from '../psychometrics/service.js';
import type { AuthContext } from '../../types.js';
import type { ReportFilterInput, ReportQueryInput } from './schemas.js';

type AsyncReturn<T> = T extends (...args: never[]) => Promise<infer R> ? R : never;

export interface ReportData {
  generatedAt: string;
  school: { id: string; name: string; npsn: string | null; city: string | null };
  filters: ReportFilterInput;
  summary: AsyncReturn<typeof overview>['summary'];
  distribution: AsyncReturn<typeof overview>['distribution'];
  trend: AsyncReturn<typeof overview>['trend'];
  modes: AsyncReturn<typeof overview>['modes'];
  results: Array<Record<string, string>>;
  classes: AsyncReturn<typeof classAnalytics>;
  objectives: AsyncReturn<typeof learningObjectiveAnalytics>;
  gains: AsyncReturn<typeof pretestPosttest>;
  items: AsyncReturn<typeof listItemAnalyses>;
  reliability: AsyncReturn<typeof reliabilityHistory>;
  remedial: AsyncReturn<typeof remedialRecommendations>;
}

function text(value: unknown): string {
  if (value === null || value === undefined) return '-';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'boolean') return value ? 'Ya' : 'Tidak';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function trimRows<T>(rows: T[], limit: number): T[] {
  return rows.slice(0, limit);
}

export async function buildReportData(ctx: AuthContext, input: ReportFilterInput): Promise<ReportData> {
  const filters = await resolveFilters(ctx, input);
  const [school] = await db
    .select({ id: schools.id, name: schools.name, npsn: schools.npsn, city: schools.city })
    .from(schools)
    .where(eq(schools.id, filters.schoolId))
    .limit(1);
  if (!school) throw notFound('Sekolah');

  if (filters.assessmentId) {
    const [assessment] = await db
      .select({ id: assessments.id })
      .from(assessments)
      .where(and(eq(assessments.id, filters.assessmentId), eq(assessments.schoolId, filters.schoolId)))
      .limit(1);
    if (!assessment) throw notFound('Asesmen');
  }

  const [overviewData, classData, objectiveData, gainData, rawResults, reliabilityData, remedialData] =
    await Promise.all([
      overview(filters),
      classAnalytics(filters),
      learningObjectiveAnalytics(filters),
      pretestPosttest(filters),
      resultRows(filters),
      reliabilityHistory(ctx, filters.schoolId),
      remedialRecommendations(ctx, {
        schoolId: filters.schoolId,
        classId: filters.classId,
        studentId: filters.studentId,
      }),
    ]);

  const itemData = filters.assessmentId
    ? await listItemAnalyses(ctx, { schoolId: filters.schoolId, assessmentId: filters.assessmentId })
    : [];

  return {
    generatedAt: new Date().toISOString(),
    school,
    filters: input,
    summary: overviewData.summary,
    distribution: overviewData.distribution,
    trend: overviewData.trend,
    modes: overviewData.modes,
    results: rawResults.map((row) => ({
      siswa: row.studentName,
      kelas: row.className ?? '-',
      asesmen: row.assessmentName,
      mapel: row.subjectName,
      mode: row.mode,
      nilai: text(row.percentage),
      lulus: text(row.passed),
      waktu: text(row.computedAt),
    })),
    classes: classData,
    objectives: objectiveData,
    gains: gainData,
    items: itemData,
    reliability: reliabilityData.filter((row) => !filters.assessmentId || row.assessmentId === filters.assessmentId),
    remedial: remedialData,
  };
}

/* ------------------------------- PDF ---------------------------------- */

function buildPdf(data: ReportData): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: 'Laporan AIS', Author: 'AIS' } });
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));

  const heading = (value: string) => {
    doc.moveDown(0.8);
    doc.font('Helvetica-Bold').fontSize(12).fillColor('#0f766e').text(value);
    doc.moveDown(0.3);
    doc.font('Helvetica').fontSize(8).fillColor('#111827');
  };

  const table = (headers: string[], rows: string[][], widths: number[]) => {
    const left = 48;
    const full = widths.reduce((total, width) => total + width, 0);
    let y = doc.y;
    const header = () => {
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#111827');
      let x = left;
      headers.forEach((label, index) => {
        doc.text(label, x, y, { width: (widths[index] ?? 80) - 6, height: 12, ellipsis: true });
        x += widths[index] ?? 80;
      });
      y += 15;
      doc.moveTo(left, y - 2).lineTo(left + full, y - 2).strokeColor('#cbd5e1').stroke();
      doc.font('Helvetica').fontSize(7.5).fillColor('#111827');
    };
    header();
    for (const row of rows) {
      if (y + 15 > doc.page.height - 48) {
        doc.addPage();
        y = 48;
        header();
      }
      let x = left;
      row.forEach((value, index) => {
        doc.text(text(value), x, y, { width: (widths[index] ?? 80) - 6, height: 12, ellipsis: true });
        x += widths[index] ?? 80;
      });
      y += 15;
    }
    doc.y = y + 6;
  };

  doc.font('Helvetica-Bold').fontSize(19).fillColor('#0f766e').text('Laporan Assessment Intelligence System');
  doc.moveDown(0.4);
  doc.font('Helvetica').fontSize(10).fillColor('#111827');
  doc.text(`Sekolah: ${data.school.name}${data.school.npsn ? ` (NPSN ${data.school.npsn})` : ''}`);
  doc.text(`Dicetak: ${data.generatedAt}`);
  const chosen = [
    data.filters.assessmentId ? `Asesmen: ${data.filters.assessmentId}` : null,
    data.filters.classId ? `Kelas: ${data.filters.classId}` : null,
    data.filters.subjectId ? `Mapel: ${data.filters.subjectId}` : null,
  ].filter(Boolean);
  if (chosen.length) doc.text(`Filter: ${chosen.join(' | ')}`);

  heading('Ringkasan eksekutif');
  table(
    ['Metrik', 'Nilai'],
    [
      ['Asesmen dalam cakupan', text(data.summary.assessments)],
      ['Peserta terdaftar', text(data.summary.participants)],
      ['Peserta selesai', text(data.summary.completed)],
      ['Tingkat penyelesaian', `${text(data.summary.completionRate)}%`],
      ['Nilai rata-rata', `${text(data.summary.averageScore)}%`],
      ['Tingkat kelulusan', `${text(data.summary.passRate)}%`],
      ['Nilai terakhir', `${text(data.summary.latestScore)}%`],
    ],
    [220, 279],
  );

  heading('Hasil ujian');
  if (data.results.length) {
    table(
      ['Siswa', 'Kelas', 'Asesmen', 'Nilai', 'Lulus', 'Waktu'],
      trimRows(data.results, 60).map((row) => [row.siswa, row.kelas, row.asesmen, row.nilai, row.lulus, row.waktu]),
      [105, 84, 145, 45, 45, 75],
    );
  } else {
    doc.text('Tidak ada hasil ujian pada filter yang dipilih.');
  }

  heading('Capaian per kelas');
  table(
    ['Kelas', 'Peserta', 'Selesai', 'Rata-rata', 'Lulus'],
    trimRows(data.classes, 25).map((row) => [
      row.className,
      text(row.participants),
      text(row.completed),
      `${text(row.averageScore)}%`,
      `${text(row.passRate)}%`,
    ]),
    [180, 70, 70, 80, 99],
  );

  heading('Capaian tujuan pembelajaran');
  table(
    ['Kode TP', 'Deskripsi', 'Dijawab', 'Benar', 'Penguasaan', 'Level'],
    trimRows(data.objectives, 30).map((row) => [
      row.code,
      row.description,
      text(row.answered),
      text(row.correct),
      `${text(row.mastery)}%`,
      row.masteryLevel,
    ]),
    [70, 190, 55, 45, 70, 69],
  );

  heading('Psikometrik dan tindak lanjut');
  const psychoRows: string[][] = [
    ...trimRows(data.reliability, 10).map((row) => [
      'Reliabilitas',
      row.assessmentName,
      text(row.coefficient),
      text(row.method),
    ]),
    ...trimRows(data.items, 15).map((row) => [
      'Butir',
      text(row.stem).slice(0, 90),
      `${text(row.difficultyIndex)} / ${text(row.itemTotalCorrelation)}`,
      text(row.interpretation),
    ]),
    ...trimRows(data.remedial, 15).map((row) => [
      'Tindak lanjut',
      `${text(row.studentName)} - ${text(row.tpCode)}`,
      `${text(row.score)}%`,
      text(row.action),
    ]),
  ];
  table(['Jenis', 'Keterangan', 'Nilai', 'Catatan'], psychoRows, [80, 205, 75, 139]);

  heading('Perbandingan pretest dan posttest');
  table(
    ['Mapel', 'Kelas', 'Pretest', 'Posttest', 'Gain'],
    trimRows(data.gains, 20).map((row) => [
      row.subjectName,
      row.className ?? '-',
      `${text(row.pretestAverage)}%`,
      `${text(row.posttestAverage)}%`,
      text(row.gain),
    ]),
    [150, 120, 75, 75, 79],
  );

  doc.moveDown(1);
  doc.fontSize(7).fillColor('#64748b').text('Dokumen ini dihasilkan otomatis oleh AIS dari data tersimpan.', {
    align: 'center',
  });

  return new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

/* ------------------------------- XLSX --------------------------------- */

function addSheet(workbook: ExcelJS.Workbook, name: string, headers: string[], rows: string[][]): void {
  const sheet = workbook.addWorksheet(name);
  sheet.addRow(headers);
  for (const row of rows) sheet.addRow(row);
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FF0F766E } };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, rows.length + 1), column: headers.length } };
  headers.forEach((header, index) => {
    const longest = rows.reduce((max, row) => Math.max(max, text(row[index]).length), header.length);
    sheet.getColumn(index + 1).width = Math.min(48, Math.max(11, longest + 2));
  });
}

const FF0F766E = 'FF0F766E';

async function buildXlsx(data: ReportData): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Assessment Intelligence System';
  workbook.created = new Date(data.generatedAt);

  addSheet(
    workbook,
    'Ringkasan',
    ['Metrik', 'Nilai'],
    [
      ['Sekolah', data.school.name],
      ['Dicetak', data.generatedAt],
      ['Asesmen', text(data.summary.assessments)],
      ['Peserta', text(data.summary.participants)],
      ['Selesai', text(data.summary.completed)],
      ['Tingkat penyelesaian', `${text(data.summary.completionRate)}%`],
      ['Nilai rata-rata', `${text(data.summary.averageScore)}%`],
      ['Tingkat kelulusan', `${text(data.summary.passRate)}%`],
      ['Nilai terakhir', `${text(data.summary.latestScore)}%`],
    ],
  );

  addSheet(
    workbook,
    'Hasil Ujian',
    ['Siswa', 'Kelas', 'Asesmen', 'Mapel', 'Mode', 'Nilai', 'Lulus', 'Waktu'],
    data.results.map((row) => [row.siswa, row.kelas, row.asesmen, row.mapel, row.mode, row.nilai, row.lulus, row.waktu]),
  );

  addSheet(
    workbook,
    'Per Kelas',
    ['Kelas', 'Peserta', 'Selesai', 'Rata-rata', 'Lulus', 'Asesmen'],
    data.classes.map((row) => [
      row.className,
      text(row.participants),
      text(row.completed),
      `${text(row.averageScore)}%`,
      `${text(row.passRate)}%`,
      text(row.assessments),
    ]),
  );

  addSheet(
    workbook,
    'Capaian TP',
    ['Kode', 'Deskripsi', 'Dijawab', 'Benar', 'Penguasaan', 'Siswa', 'Siswa mahir', 'Level'],
    data.objectives.map((row) => [
      row.code,
      row.description,
      text(row.answered),
      text(row.correct),
      `${text(row.mastery)}%`,
      text(row.students),
      text(row.masteredStudents),
      row.masteryLevel,
    ]),
  );

  addSheet(
    workbook,
    'Psikometrik',
    ['Jenis', 'Keterangan', 'Nilai', 'Keterangan lain'],
    [
      ...data.reliability.map((row) => [
        'Reliabilitas',
        row.assessmentName,
        text(row.coefficient),
        `${text(row.method)} | n=${text(row.sampleSize)} | butir=${text(row.itemCount)}`,
      ]),
      ...data.items.map((row) => [
        'Butir',
        text(row.stem),
        text(row.difficultyIndex),
        `${text(row.interpretation)} | ${text(row.recommendation)}`,
      ]),
      ...data.remedial.map((row) => [
        'Tindak lanjut',
        `${text(row.studentName)} - ${text(row.tpCode)}`,
        `${text(row.score)}%`,
        text(row.action),
      ]),
    ],
  );

  addSheet(
    workbook,
    'Pretest Posttest',
    ['Mapel', 'Kelas', 'Pretest', 'Posttest', 'Siswa berpasangan', 'Gain', 'Status'],
    data.gains.map((row) => [
      row.subjectName,
      row.className ?? '-',
      `${text(row.pretestAverage)}%`,
      `${text(row.posttestAverage)}%`,
      text(row.matchedStudents),
      text(row.gain),
      row.effect,
    ]),
  );

  addSheet(
    workbook,
    'Distribusi',
    ['Rentang', 'Jumlah'],
    data.distribution.map((row) => [row.label, text(row.count)]),
  );

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

/* ------------------------------- CSV ---------------------------------- */

function buildCsv(data: ReportData): Buffer {
  const header = ['Sekolah', 'Siswa', 'Kelas', 'Asesmen', 'Mapel', 'Mode', 'Nilai', 'Lulus', 'Waktu'];
  const escape = (value: string) => `"${value.replaceAll('"', '""')}"`;
  const lines = [header, ...data.results.map((row) => [
    data.school.name,
    row.siswa,
    row.kelas,
    row.asesmen,
    row.mapel,
    row.mode,
    row.nilai,
    row.lulus,
    row.waktu,
  ])].map((row) => row.map(escape).join(','));
  return Buffer.from(`\uFEFF${lines.join('\r\n')}\r\n`, 'utf8');
}

/* ------------------------------- DOCX --------------------------------- */

function paragraph(value: string, heading?: typeof HeadingLevel[keyof typeof HeadingLevel]): Paragraph {
  return new Paragraph({
    children: [new TextRun({ text: value, bold: heading !== undefined, size: heading ? 28 : 20 })],
    ...(heading ? { heading } : {}),
    spacing: { after: 120 },
  });
}

function docxTable(headers: string[], rows: string[][]): Table {
  const cell = (value: string, bold = false) =>
    new TableCell({
      children: [new Paragraph({ children: [new TextRun({ text: text(value), bold, size: 16 })] })],
    });
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({ children: headers.map((header) => cell(header, true)) }),
      ...trimRows(rows, 40).map((row) => new TableRow({ children: row.map((value) => cell(value)) })),
    ],
  });
}

async function buildDocx(data: ReportData): Promise<Buffer> {
  const children: Array<Paragraph | Table> = [];
  children.push(paragraph('Laporan Assessment Intelligence System', HeadingLevel.TITLE));
  children.push(paragraph(`Sekolah: ${data.school.name}`));
  children.push(paragraph(`Dicetak: ${data.generatedAt}`));
  children.push(paragraph('Ringkasan eksekutif', HeadingLevel.HEADING_1));
  children.push(
    docxTable(
      ['Metrik', 'Nilai'],
      [
        ['Asesmen', text(data.summary.assessments)],
        ['Peserta', text(data.summary.participants)],
        ['Selesai', text(data.summary.completed)],
        ['Penyelesaian', `${text(data.summary.completionRate)}%`],
        ['Rata-rata', `${text(data.summary.averageScore)}%`],
        ['Kelulusan', `${text(data.summary.passRate)}%`],
      ],
    ),
  );
  children.push(paragraph('Hasil ujian', HeadingLevel.HEADING_1));
  children.push(
    docxTable(
      ['Siswa', 'Kelas', 'Asesmen', 'Nilai', 'Lulus'],
      data.results.map((row) => [row.siswa, row.kelas, row.asesmen, `${row.nilai}%`, row.lulus]),
    ),
  );
  children.push(paragraph('Capaian tujuan pembelajaran', HeadingLevel.HEADING_1));
  children.push(
    docxTable(
      ['Kode TP', 'Deskripsi', 'Penguasaan', 'Level'],
      data.objectives.map((row) => [row.code, row.description, `${text(row.mastery)}%`, row.masteryLevel]),
    ),
  );
  children.push(paragraph('Psikometrik dan tindak lanjut', HeadingLevel.HEADING_1));
  children.push(
    docxTable(
      ['Jenis', 'Keterangan', 'Nilai', 'Catatan'],
      [
        ...data.reliability.map((row) => [
          'Reliabilitas',
          row.assessmentName,
          text(row.coefficient),
          text(row.method),
        ]),
        ...data.items.map((row) => ['Butir', text(row.stem), text(row.difficultyIndex), text(row.interpretation)]),
        ...data.remedial.map((row) => [
          'Tindak lanjut',
          `${text(row.studentName)} - ${text(row.tpCode)}`,
          `${text(row.score)}%`,
          text(row.action),
        ]),
      ],
    ),
  );
  children.push(
    paragraph('Laporan ini dihasilkan otomatis oleh AIS dari data yang tersimpan di database.', undefined),
  );
  const document = new Document({ sections: [{ children }] });
  return Packer.toBuffer(document);
}

export async function generateReport(input: ReportQueryInput, data: ReportData): Promise<Buffer> {
  switch (input.format) {
    case 'pdf':
      return buildPdf(data);
    case 'xlsx':
      return buildXlsx(data);
    case 'csv':
      return buildCsv(data);
    case 'docx':
      return buildDocx(data);
    default:
      throw notFound('Format laporan');
  }
}
