import { inflateRawSync } from 'node:zlib';

/**
 * Pembaca DOCX minimal tanpa dependensi tambahan. DOCX adalah arsip ZIP yang berisi
 * word/document.xml. Kami hanya membaca entri itu, lalu mengambil teks paragrafnya.
 */
function readZipEntry(zip: Buffer, wanted: string): Buffer | null {
  const signature = 0x06054b50;
  let eocd = -1;
  for (let offset = zip.length - 22; offset >= Math.max(0, zip.length - 65_557); offset--) {
    if (zip.readUInt32LE(offset) === signature) {
      eocd = offset;
      break;
    }
  }
  if (eocd < 0) throw new Error('Berkas DOCX bukan arsip ZIP yang valid.');

  const count = zip.readUInt16LE(eocd + 10);
  let cursor = zip.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error('Struktur direktori DOCX rusak.');
    }
    const method = zip.readUInt16LE(cursor + 10);
    const compressedSize = zip.readUInt32LE(cursor + 20);
    const nameLength = zip.readUInt16LE(cursor + 28);
    const extraLength = zip.readUInt16LE(cursor + 30);
    const commentLength = zip.readUInt16LE(cursor + 32);
    const localOffset = zip.readUInt32LE(cursor + 42);
    const name = zip.subarray(cursor + 46, cursor + 46 + nameLength).toString('utf8');
    if (name === wanted) {
      if (zip.readUInt32LE(localOffset) !== 0x04034b50) {
        throw new Error('Lokasi data DOCX tidak valid.');
      }
      const localNameLength = zip.readUInt16LE(localOffset + 26);
      const localExtraLength = zip.readUInt16LE(localOffset + 28);
      const start = localOffset + 30 + localNameLength + localExtraLength;
      const compressed = zip.subarray(start, start + compressedSize);
      return method === 8 ? inflateRawSync(compressed) : Method0(compressed);
    }
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return null;
}

function Method0(data: Buffer): Buffer {
  return data;
}

function decodeXml(value: string): string {
  return value
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replaceAll(/&#(\d+);/g, (_, decimal: string) => String.fromCodePoint(Number(decimal)))
    .replaceAll('&amp;', '&');
}

export function extractDocxParagraphs(contentBase64: string): string[] {
  const zip = Buffer.from(contentBase64, 'base64');
  if (zip.length < 22) throw new Error('Berkas DOCX kosong atau terpotong.');
  const xml = readZipEntry(zip, 'word/document.xml')?.toString('utf8');
  if (!xml) throw new Error('Berkas DOCX tidak memiliki word/document.xml.');

  const paragraphs = xml.match(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g) ?? [];
  const result: string[] = [];
  for (const paragraph of paragraphs) {
    const normalized = paragraph
      .replaceAll(/<w:tab\b[^>]*\/>/g, '\t')
      .replaceAll(/<w:br\b[^>]*\/>/g, '\n');
    const parts = [...normalized.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)].map((match) =>
      decodeXml(match[1] ?? ''),
    );
    const text = parts.join('').trim();
    if (text) result.push(text);
  }
  return result;
}

export interface DocxDraft {
  type: 'multiple_choice' | 'multiple_response' | 'short_answer' | 'matching';
  stem: string;
  cognitiveLevel: 'C1' | 'C2' | 'C3' | 'C4' | 'C5' | 'C6';
  weight: number;
  options?: Array<{ label: string; content: string; isCorrect: boolean; orderIndex: number }>;
  rubric?: { acceptedAnswers: string[]; maxScore: number };
  explanation?: string;
  warnings: string[];
}

/** Heuristik paragraf DOCX menjadi draft soal; guru tetap harus menyetujui/mengoreksi. */
export function parseQuestionDrafts(lines: readonly string[]): DocxDraft[] {
  const drafts: DocxDraft[] = [];
  let current: DocxDraft | null = null;

  const flush = () => {
    if (!current) return;
    if (current.stem.trim()) drafts.push(current);
    current = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const stemMatch = /^(\d{1,3})[.)]\s+(.+)$/.exec(line);
    const optionMatch = /^([A-Ea-e])[.)]\s+(.+)$/.exec(line);
    const answerMatch = /^(Jawaban|Kunci|Answer)\s*[:.]\s*([A-Ea-e])\b(.*)$/i.exec(line);
    const explanationMatch = /^(Pembahasan|Penjelasan|Explanation)\s*[:.]\s*(.+)$/i.exec(line);
    const levelMatch = /^(Level| tingkat)\s*[:.]\s*(C[1-6])\b/i.exec(line);

    if (stemMatch) {
      flush();
      current = {
        type: 'multiple_choice',
        stem: stemMatch[2]!,
        cognitiveLevel: 'C2',
        weight: 1,
        options: [],
        warnings: [],
      };
      continue;
    }

    if (!current) continue;

    if (optionMatch) {
      current.options ??= [];
      current.options.push({
        label: optionMatch[1]!.toUpperCase(),
        content: optionMatch[2]!,
        isCorrect: false,
        orderIndex: current.options.length,
      });
      continue;
    }

    if (answerMatch) {
      const label = answerMatch[2]!.toUpperCase();
      for (const option of current.options ?? []) option.isCorrect = option.label === label;
      continue;
    }

    if (explanationMatch) {
      current.explanation = explanationMatch[2]!;
      continue;
    }

    if (levelMatch) {
      current.cognitiveLevel = levelMatch[2]!.toUpperCase() as DocxDraft['cognitiveLevel'];
      continue;
    }

    if (/\b(jawaban|pembahasan|kunci)\b/i.test(line) && (current.options?.length ?? 0) > 0) {
      current.warnings.push(`Baris tidak dikenali: ${line.slice(0, 120)}`);
      continue;
    }

    current.stem += ` ${line}`;
  }
  flush();

  for (const draft of drafts) {
    const correct = (draft.options ?? []).filter((option) => option.isCorrect).length;
    if (!draft.options?.length) {
      draft.type = 'short_answer';
      draft.rubric = { acceptedAnswers: [], maxScore: 1 };
      draft.warnings.push('Opsi tidak ditemukan; draft dianggap uraian singkat. Isi jawaban accepted sebelum menyimpan.');
    } else if (correct > 1) {
      draft.type = 'multiple_response';
    }
    if (correct === 0 && draft.type !== 'short_answer') {
      draft.warnings.push('Kunci jawaban tidak ditemukan. Tentukan kunci sebelum menyetujui.');
    }
  }

  return drafts;
}
