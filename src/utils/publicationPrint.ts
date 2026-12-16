import { escapeHtml } from './printHtml';

export function buildChapterPrintHtml(chapter: {
  publicationTitle: string;
  ata: string;
  title: string;
  startPage: number;
  endPage: number;
  text: string;
}): string {
  const publication = escapeHtml(chapter.publicationTitle);
  const ata = escapeHtml(chapter.ata);
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${publication} - ATA ${ata}</title>
    <style>
      body { font-family: Arial, sans-serif; margin: 24px; color: #111827; }
      h1 { font-size: 18px; margin: 0 0 4px; }
      h2 { font-size: 14px; margin: 0 0 16px; color: #374151; font-weight: 600; }
      .meta { margin-bottom: 16px; font-size: 12px; color: #4b5563; }
      pre { white-space: pre-wrap; font-family: Arial, sans-serif; line-height: 1.45; font-size: 12px; }
      @media print { body { margin: 12mm; } }
    </style>
  </head>
  <body>
    <h1>${publication}</h1>
    <h2>ATA ${ata} - ${escapeHtml(chapter.title)}</h2>
    <div class="meta">Pages ${chapter.startPage}-${chapter.endPage}</div>
    <pre>${escapeHtml(chapter.text)}</pre>
  </body>
</html>`;
}
