'use strict';

async function downloadReportPdf(report, fmt) {
  const { PDFDocument, StandardFonts, rgb } = PDFLib;
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const black = rgb(0.10, 0.16, 0.13);
  const gray = rgb(0.89, 0.93, 0.90);
  const filename = `Reporte-COTECNOVA-${report.from}-a-${report.through}.pdf`;
  doc.setTitle('Reporte de ocupación y afluencia | COTECNOVA');
  doc.setAuthor('Parqueadero COTECNOVA');
  const groups = [];
  for (let i = 0; i < report.days.length; i += 31) groups.push(report.days.slice(i, i + 31));
  groups.forEach((rows, i) => {
    const page = doc.addPage([595, 842]);
    const write = (value, x, y, size = 10, heavy = false) => page.drawText(String(value),
      { x, y, size, font: heavy ? bold : font, color: black });
    write('COTECNOVA | Parqueadero institucional', 48, 791, 11, true);
    write('Reporte de ocupación y afluencia', 48, 758, 25, true);
    write(`Periodo: ${report.from} a ${report.through}  |  Capacidad: ${fmt.capacity} cupos`, 48, 733);
    write(`Ingresos: ${report.entries}     Salidas: ${report.exits}`, 48, 709, 13, true);
    page.drawRectangle({ x: 48, y: 661, width: 499, height: 23, color: gray });
    const x = [58, 194, 273, 352];
    ['Fecha', 'Ingresos', 'Salidas', 'Ocupación promedio / aforo'].forEach((value, j) => write(value, x[j], 669, 10, true));
    rows.forEach((row, j) => {
      const y = 646 - j * 17;
      if (j % 2 === 0) page.drawRectangle({ x: 48, y: y - 4, width: 499, height: 16, color: rgb(.965,.975,.967) });
      [fmt.day(row.day), row.entries, row.exits,
        `${fmt.number(row.average)} / ${fmt.capacity}  (${fmt.number(row.average * 100 / fmt.capacity)} %)`]
        .forEach((value, k) => write(value, x[k], y));
    });
    write('Ocupación promedio diaria: minutos de permanencia del día divididos entre 1.440.', 48, 85, 9);
    write('Hora de Colombia. Los rechazos no cuentan como ingresos.', 48, 70, 9);
    write(`Prototipo académico  |  Página ${i + 1} de ${groups.length}`, 48, 47, 9);
  });
  const bytes = await doc.save();
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const anchor = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
