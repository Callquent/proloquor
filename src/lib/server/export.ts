import path from "path";
import type { Readable } from "stream";
import sharp from "sharp";
import { filePath } from "./storage";

export type ExportPhoto = { filename: string; caption: string };

// Les modules suivants sont chargés à la demande, avec une lecture tolérante de leur export par défaut
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const pick = (mod: any) => mod?.default?.default ?? mod?.default ?? mod;

// Nettoie un texte pour en faire un nom de fichier
export function safeName(s: string, max = 80) {
  return s
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
}

const xml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/* ---------------------------------------------------------------- ZIP (originaux, en flux) */

export async function buildZip(photos: ExportPhoto[]): Promise<Readable> {
  const archiver = pick(await import("archiver"));
  // Les photos sont déjà compressées : on les stocke telles quelles (rapide, peu de mémoire)
  const archive = archiver("zip", { store: true });
  const pad = Math.max(3, String(photos.length).length);
  photos.forEach((p, i) => {
    const label = safeName(p.caption, 60);
    const name = `${String(i + 1).padStart(pad, "0")}${label ? ` - ${label}` : ""}${path.extname(p.filename)}`;
    archive.file(filePath(p.filename), { name });
  });
  void archive.finalize();
  return archive;
}

/* ---------------------------------------------------------------- Diapositives (pptx, odp) */

// Format 16:9, fond sombre, une photo par diapositive, légende en bas
const BG = "111111";
const CAPTION_FRACTION = 0.115; // part de la hauteur réservée à la légende

type Slide = { data: Buffer; width: number; height: number; caption: string };

async function renderSlides(photos: ExportPhoto[]): Promise<Slide[]> {
  const slides: Slide[] = new Array(photos.length);
  let next = 0;
  const worker = async () => {
    while (next < photos.length) {
      const i = next++;
      // JPEG 1920 px max : compatible partout (PowerPoint, LibreOffice, Keynote) et léger
      const { data, info } = await sharp(filePath(photos[i].filename))
        .rotate()
        .flatten({ background: `#${BG}` })
        .resize(1920, 1080, { fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 85 })
        .toBuffer({ resolveWithObject: true });
      slides[i] = { data, width: info.width, height: info.height, caption: photos[i].caption.trim() };
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, photos.length) }, worker));
  return slides;
}

// Place l'image au centre de la zone disponible, sans la déformer ni l'agrandir au-delà de la zone
function place(s: Slide, slideW: number, slideH: number) {
  const areaH = s.caption ? slideH * (1 - CAPTION_FRACTION) : slideH;
  const scale = Math.min(slideW / s.width, areaH / s.height);
  const w = s.width * scale;
  const h = s.height * scale;
  return { x: (slideW - w) / 2, y: (areaH - h) / 2, w, h };
}

/* ---------------------------------------------------------------- PowerPoint (.pptx) */

export async function buildPptx(photos: ExportPhoto[], title: string): Promise<Buffer> {
  const PptxGenJS = pick(await import("pptxgenjs"));
  const slides = await renderSlides(photos);

  const W = 10; // pouces (LAYOUT_16x9)
  const H = 5.625;
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_16x9";
  pptx.title = title;

  for (const s of slides) {
    const slide = pptx.addSlide();
    slide.background = { color: BG };
    const { x, y, w, h } = place(s, W, H);
    slide.addImage({ data: `image/jpeg;base64,${s.data.toString("base64")}`, x, y, w, h });
    if (s.caption) {
      const captionH = H * CAPTION_FRACTION;
      slide.addText(s.caption, {
        x: 0.4,
        y: H - captionH,
        w: W - 0.8,
        h: captionH,
        align: "center",
        valign: "middle",
        color: "FFFFFF",
        fontSize: 16,
        fontFace: "Georgia",
      });
    }
  }
  return repairPptx((await pptx.write({ outputType: "nodebuffer" })) as Buffer);
}

// pptxgenjs déclare un « slideMaster » par diapositive alors qu'un seul existe :
// PowerPoint refuse alors d'ouvrir le fichier. On retire les déclarations sans fichier.
async function repairPptx(data: Buffer): Promise<Buffer> {
  const JSZip = pick(await import("jszip"));
  const zip = await JSZip.loadAsync(data);
  const types = "[Content_Types].xml";
  const content: string = await zip.file(types).async("string");
  zip.file(
    types,
    content.replace(/<Override PartName="\/([^"]+)"[^>]*\/>/g, (tag: string, part: string) => (zip.file(part) ? tag : ""))
  );
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

/* ---------------------------------------------------------------- OpenDocument (.odp) */

const ODP_MIME = "application/vnd.oasis.opendocument.presentation";
const NS =
  'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" ' +
  'xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" ' +
  'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" ' +
  'xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" ' +
  'xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" ' +
  'xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" ' +
  'xmlns:presentation="urn:oasis:names:tc:opendocument:xmlns:presentation:1.0" ' +
  'xmlns:xlink="http://www.w3.org/1999/xlink"';

export async function buildOdp(photos: ExportPhoto[], title: string): Promise<Buffer> {
  const JSZip = pick(await import("jszip"));
  const slides = await renderSlides(photos);

  const W = 28; // cm (16:9)
  const H = 15.75;
  const cm = (n: number) => `${n.toFixed(3)}cm`;
  const images = slides.map((_, i) => `Pictures/photo-${String(i + 1).padStart(4, "0")}.jpg`);

  const pages = slides
    .map((s, i) => {
      const { x, y, w, h } = place(s, W, H);
      const captionH = H * CAPTION_FRACTION;
      const caption = s.caption
        ? `<draw:frame draw:style-name="gr2" draw:layer="layout" svg:width="${cm(W - 2)}" svg:height="${cm(captionH)}" svg:x="${cm(1)}" svg:y="${cm(H - captionH)}"><draw:text-box><text:p text:style-name="P1">${xml(s.caption)}</text:p></draw:text-box></draw:frame>`
        : "";
      return (
        `<draw:page draw:name="Photo ${i + 1}" draw:style-name="dp1" draw:master-page-name="Default">` +
        `<draw:frame draw:style-name="gr1" draw:layer="layout" svg:width="${cm(w)}" svg:height="${cm(h)}" svg:x="${cm(x)}" svg:y="${cm(y)}">` +
        `<draw:image xlink:href="${images[i]}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/></draw:frame>` +
        `${caption}</draw:page>`
      );
    })
    .join("");

  const content =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<office:document-content ${NS} office:version="1.3">` +
    `<office:automatic-styles>` +
    `<style:style style:name="dp1" style:family="drawing-page"><style:drawing-page-properties presentation:background-visible="true" presentation:background-objects-visible="true" draw:background-size="border" draw:fill="solid" draw:fill-color="#${BG}"/></style:style>` +
    `<style:style style:name="gr1" style:family="graphic"><style:graphic-properties draw:stroke="none" draw:fill="none"/></style:style>` +
    `<style:style style:name="gr2" style:family="graphic"><style:graphic-properties draw:stroke="none" draw:fill="none" draw:textarea-vertical-align="middle" draw:auto-grow-height="false" fo:padding-top="0cm" fo:padding-bottom="0cm" fo:padding-left="0cm" fo:padding-right="0cm"/></style:style>` +
    `<style:style style:name="P1" style:family="paragraph"><style:paragraph-properties fo:text-align="center"/><style:text-properties fo:color="#ffffff" fo:font-size="20pt" fo:font-family="Georgia"/></style:style>` +
    `</office:automatic-styles>` +
    `<office:body><office:presentation>${pages}</office:presentation></office:body>` +
    `</office:document-content>`;

  const styles =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<office:document-styles ${NS} office:version="1.3">` +
    `<office:automatic-styles><style:page-layout style:name="PM1"><style:page-layout-properties fo:margin-top="0cm" fo:margin-bottom="0cm" fo:margin-left="0cm" fo:margin-right="0cm" fo:page-width="${cm(W)}" fo:page-height="${cm(H)}" style:print-orientation="landscape"/></style:page-layout></office:automatic-styles>` +
    `<office:master-styles><style:master-page style:name="Default" style:page-layout-name="PM1"/></office:master-styles>` +
    `</office:document-styles>`;

  const meta =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<office:document-meta xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" office:version="1.3">` +
    `<office:meta><dc:title>${xml(title)}</dc:title><meta:generator>Diaporama photos</meta:generator></office:meta></office:document-meta>`;

  const entry = (p: string, type: string) =>
    `<manifest:file-entry manifest:full-path="${p}" manifest:media-type="${type}"/>`;
  const manifest =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">` +
    `<manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="${ODP_MIME}"/>` +
    entry("content.xml", "text/xml") +
    entry("styles.xml", "text/xml") +
    entry("meta.xml", "text/xml") +
    images.map((p) => entry(p, "image/jpeg")).join("") +
    `</manifest:manifest>`;

  const zip = new JSZip();
  // Le fichier "mimetype" doit venir en premier et ne pas être compressé
  zip.file("mimetype", ODP_MIME, { compression: "STORE", createFolders: false });
  zip.file("META-INF/manifest.xml", manifest, { createFolders: false });
  zip.file("meta.xml", meta, { createFolders: false });
  zip.file("styles.xml", styles, { createFolders: false });
  zip.file("content.xml", content, { createFolders: false });
  slides.forEach((s, i) => zip.file(images[i], s.data, { compression: "STORE", createFolders: false }));
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
