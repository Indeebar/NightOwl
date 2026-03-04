export async function generateTailoredResume(tailoredData, ownerName, companyName) {
    const { PDFDocument, StandardFonts, rgb } = window.PDFLib;
    const pdfDoc = await PDFDocument.create();

    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    let page = pdfDoc.addPage();
    const { width, height } = page.getSize();

    const margin = 40;
    let y = height - margin;

    const drawText = (text, size, font, color = rgb(0, 0, 0), align = 'left') => {
        // very basic text wrapping
        const maxW = width - (margin * 2);
        const words = text.split(' ');
        let line = '';

        for (const word of words) {
            const testLine = line + word + ' ';
            const tw = font.widthOfTextAtSize(testLine, size);
            if (tw > maxW && line !== '') {
                page.drawText(line, { x: margin, y, size, font, color });
                y -= (size + 4);
                line = word + ' ';
            } else {
                line = testLine;
            }
        }

        // Check if page break needed
        if (y < margin + 20) {
            page = pdfDoc.addPage();
            y = height - margin;
        }

        page.drawText(line, { x: margin, y, size, font, color });
        y -= (size + 8);
    };

    const drawSectionHeader = (title) => {
        y -= 10;
        if (y < margin + 30) {
            page = pdfDoc.addPage();
            y = height - margin;
        }
        drawText(title.toUpperCase(), 11, fontBold);
        page.drawLine({
            start: { x: margin, y: y + 4 },
            end: { x: width - margin, y: y + 4 },
            thickness: 1,
            color: rgb(0.8, 0.8, 0.8)
        });
        y -= 10;
    };

    // Header
    drawText(ownerName || 'Jane Doe', 20, fontBold);
    drawText('Software Engineer | Contact attached in generic resume', 9, fontRegular, rgb(0.5, 0.5, 0.5));
    y -= 10;

    // Summary
    if (tailoredData.summary) {
        drawSectionHeader('Summary');
        drawText(tailoredData.summary, 9, fontRegular);
    }

    // Skills
    if (tailoredData.skills && tailoredData.skills.length > 0) {
        drawSectionHeader('Skills');
        drawText(tailoredData.skills.join(', '), 9, fontRegular);
    }

    // Experience
    if (tailoredData.experience && tailoredData.experience.length > 0) {
        drawSectionHeader('Experience');
        for (const exp of tailoredData.experience) {
            drawText(`${exp.role} @ ${exp.company} (${exp.duration})`, 10, fontBold);
            y -= 2;
            for (const bullet of exp.bullets) {
                drawText(`• ${bullet}`, 9, fontRegular);
            }
            y -= 5;
        }
    }

    // Projects
    if (tailoredData.projects && tailoredData.projects.length > 0) {
        drawSectionHeader('Projects');
        for (const proj of tailoredData.projects) {
            const techStr = (proj.tech && proj.tech.length) ? ` [${proj.tech.join(', ')}]` : '';
            drawText(`${proj.name}${techStr}`, 10, fontBold);
            y -= 2;
            drawText(proj.description, 9, fontRegular);
            y -= 5;
        }
    }

    // Education
    if (tailoredData.education && tailoredData.education.length > 0) {
        drawSectionHeader('Education');
        for (const edu of tailoredData.education) {
            drawText(`${edu.degree} — ${edu.institution} (${edu.year})`, 9, fontRegular);
        }
    }

    const pdfBytes = await pdfDoc.save();
    const blob = new Blob([pdfBytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);

    const safeCompany = (companyName || 'Company').replace(/\s+/g, '_');
    const safeOwner = (ownerName || 'Candidate').replace(/\s+/g, '_');
    const filename = `${safeOwner}_Resume_${safeCompany}.pdf`;

    chrome.downloads.download({
        url: url,
        filename: filename,
        saveAs: true
    });
}
