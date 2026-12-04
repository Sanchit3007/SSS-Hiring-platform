import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { parseQuestionPaper } from './parseQuestionPaper';

GlobalWorkerOptions.workerSrc = workerUrl;

const exponentDigits = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const raisedNumber = /^[+−\-⁺⁻]?[0-9⁰¹²³⁴⁵⁶⁷⁸⁹]+$/u;

function readPageLines(items) {
  const lines = [];
  let line = '';
  let previous;
  let baseline;

  for (const item of items) {
    if (typeof item.str !== 'string') continue;

    const rise = baseline ? item.transform[5] - baseline.transform[5] : 0;
    let gap = previous ? item.transform[4] - (previous.transform[4] + previous.width) : 0;
    const isExponent = baseline && previous && /[\p{L}\p{N})\]]$/u.test(line)
      && raisedNumber.test(item.str) && rise > 1 && rise <= baseline.height * 0.75
      && item.height <= baseline.height && Math.abs(gap) <= baseline.height * 0.25;

    if (!isExponent && item.str.trim() && baseline && Math.abs(rise) > 2) {
      lines.push(line);
      line = '';
      baseline = undefined;
      gap = 0;
    }

    if (isExponent) {
      line += item.str.replace(/[0-9+−-]/g, (char) => char === '+' ? '⁺' : /[−-]/.test(char) ? '⁻' : exponentDigits[Number(char)]);
    } else {
      if (gap > 1) line += ' ';
      line += item.str;
      if (!baseline && item.str.trim()) baseline = item;
    }

    if (item.hasEOL) {
      lines.push(line);
      line = '';
      previous = undefined;
      baseline = undefined;
    } else if (item.str) {
      previous = item;
    }
  }

  lines.push(line);
  return lines.join('\n').trim();
}

export async function readQuestionPaperPdf(file) {
  if (!/\.pdf$/i.test(file.name) || !file.size) throw new Error('Choose a valid PDF file.');
  if (file.size > 10 * 1024 * 1024) throw new Error('Choose a PDF of 10 MB or less.');

  const task = getDocument({ data: await file.arrayBuffer(), isEvalSupported: false, stopAtErrors: true });
  const pages = [];
  const unreadablePages = [];

  try {
    const pdf = await task.promise;
    if (pdf.numPages > 100) throw new Error('Choose a PDF with 100 pages or fewer.');

    let textLength = 0;
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const text = readPageLines(content.items);
      page.cleanup();
      textLength += text.length;
      if (textLength > 250_000) throw new Error('This PDF contains too much text. Split it into smaller papers and try again.');
      if (text) pages.push(text);
      else unreadablePages.push(pageNumber);
    }
  } catch (error) {
    if (error.name === 'PasswordException') throw new Error('Choose a PDF without password protection.');
    if (error.name === 'InvalidPDFException' || error.name === 'UnknownErrorException') {
      throw new Error('Could not read this PDF. Try exporting it again and selecting the new file.');
    }
    throw error;
  } finally {
    await task.destroy();
  }

  if (!pages.length) {
    throw new Error('This PDF has no selectable text. Run OCR on a scanned paper or export a text-based PDF and try again.');
  }

  return { paper: parseQuestionPaper(pages.join('\n'), file.name), unreadablePages };
}
