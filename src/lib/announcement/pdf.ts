/** The announcement as A4 pages. */
import type { PDFPage } from "pdf-lib";
import QRCode from "qrcode";
import { A4, MM, PdfSheet, wrapText, type PdfFont } from "@/lib/pdf/document";
import type { AnnouncementContent } from "./content";

const [LEFT, RIGHT, TOP, BOTTOM] = [22 * MM, A4.width - 22 * MM, A4.height - 20 * MM, 20 * MM];
const COLUMN = LEFT + 46 * MM;
const QR = 32 * MM;

/** Words wider than the line (a web address) are cut into pieces. */
function lines(font: PdfFont, text: string, size: number, width: number): string[] {
  return wrapText(font, text, size, width).flatMap((line) => {
    const out: string[] = [];
    let rest = line;
    while (font.width(rest, size) > width) {
      let n = rest.length - 1;
      while (n > 1 && font.width(rest.slice(0, n), size) > width) n--;
      out.push(rest.slice(0, n));
      rest = rest.slice(n);
    }
    return [...out, rest];
  });
}

export async function announcementPdf(content: AnnouncementContent, logo: Uint8Array | null): Promise<Uint8Array<ArrayBuffer>> {
  const sheet = await PdfSheet.create(`${content.heading}: ${content.title}`);
  const pages: PDFPage[] = [];
  let page!: PDFPage;
  let y = 0;
  const next = () => {
    page = sheet.page();
    pages.push(page);
    y = TOP;
  };
  const room = (height: number) => {
    if (y - height < BOTTOM) next();
  };
  const write = (text: string, x: number, size: number, font: PdfFont, width: number, step = size * 1.4, gray = 0) => {
    for (const line of lines(font, text, size, width)) {
      room(step);
      y -= step;
      sheet.text(page, line, { x, y, size, font, gray });
    }
  };

  next();
  let width = RIGHT - LEFT;
  let logoBottom = TOP;
  if (logo) {
    const image = await sheet.doc.embedPng(logo);
    const size = image.scaleToFit(42 * MM, 28 * MM);
    page.drawImage(image, { x: RIGHT - size.width, y: TOP - size.height, ...size });
    width -= size.width + 6 * MM;
    logoBottom = TOP - size.height;
  }
  write(content.heading, LEFT, 11, sheet.regular, width, 12, 0.35);
  y -= 4;
  write(content.title, LEFT, 21, sheet.bold, width, 25);
  if (content.subtitle) {
    y -= 3;
    write(content.subtitle, LEFT, 11.5, sheet.regular, width, 16);
  }
  y = Math.min(y, logoBottom) - 12;
  page.drawLine({ start: { x: LEFT, y }, end: { x: RIGHT, y }, thickness: 1 });
  y -= 6;
  if (content.intro) {
    write(content.intro, LEFT, 10.5, sheet.regular, RIGHT - LEFT);
    y -= 8;
  }

  for (const section of content.sections) {
    y -= 6;
    const heading = lines(sheet.bold, section.heading, 10.5, COLUMN - LEFT - 4 * MM);
    room(heading.length * 15);
    heading.forEach((line, i) => sheet.text(page, line, { x: LEFT, y: y - 15 * (i + 1), size: 10.5, font: sheet.bold }));
    const [start, startPage] = [y, page];
    for (const line of section.lines) write(line, COLUMN, 10.5, sheet.regular, RIGHT - COLUMN, 15);
    if (page === startPage) y = Math.min(y, start - heading.length * 15);
  }
  for (const own of content.texts) {
    y -= 12;
    room(36);
    write(own.title, LEFT, 12, sheet.bold, RIGHT - LEFT, 17);
    write(own.text, LEFT, 10.5, sheet.regular, RIGHT - LEFT, 15);
  }
  if (content.qr) {
    const image = await sheet.doc.embedPng(await QRCode.toBuffer(content.qr.url, { margin: 1, width: 512 }));
    y -= 16;
    room(QR);
    page.drawImage(image, { x: LEFT, y: y - QR, width: QR, height: QR });
    const [top, x] = [y, LEFT + QR + 5 * MM];
    y -= QR / 2 - 14;
    write(content.qr.caption, x, 12, sheet.bold, RIGHT - x, 16);
    write(content.qr.url, x, 9, sheet.regular, RIGHT - x, 13);
    y = Math.min(y, top - QR);
  }
  pages.forEach((p, i) => {
    sheet.text(p, content.title, { x: LEFT, y: 11 * MM, size: 8.5, font: sheet.regular, gray: 0.4, maxWidth: 120 * MM });
    if (pages.length > 1) sheet.text(p, content.page(i + 1, pages.length), { x: RIGHT, y: 11 * MM, size: 8.5, font: sheet.regular, gray: 0.4, align: "right" });
  });
  return sheet.save();
}
