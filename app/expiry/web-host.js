/* جسر المتصفح والويب (PWA / iPhone Safari):
   يُوفّر نفس واجهة window.morsadHost عند تشغيل التطبيق في المتصفح خارج Electron
   (تصدير Excel بنفس تنسيق ويندوز، والطباعة/حفظ PDF، وحفظ واستيراد الملفات، ومعلومات الإصدار)
   دون المساس بعمل تطبيق سطح المكتب على Windows إطلاقًا. */
(function () {
  "use strict";
  if (typeof window === "undefined" || window.morsadHost) return;

  var excelLoading = null;
  function loadExcelJS() {
    if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
    if (excelLoading) return excelLoading;
    excelLoading = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = "vendor/exceljs.min.js";
      s.onload = function () {
        if (window.ExcelJS) resolve(window.ExcelJS);
        else { excelLoading = null; reject(new Error("ExcelJS unavailable")); }
      };
      s.onerror = function () { excelLoading = null; reject(new Error("Failed to load ExcelJS")); };
      document.head.appendChild(s);
    });
    return excelLoading;
  }

  function reportTitle(report, fallback) {
    return (report && typeof report.title === "string" && report.title.trim())
      ? report.title.trim().slice(0, 120) : fallback;
  }
  function safePrefix(report, fallback) {
    return String((report && typeof report.filePrefix === "string" && report.filePrefix.trim()) || fallback)
      .replace(/[<>:"/\\|?*]/g, "-").slice(0, 60);
  }
  function reportParts(report, rows) {
    var parts = Array.isArray(report && report.parts) ? report.parts.filter(function (p) { return p && typeof p === "object"; }) : [];
    if (parts.length < 2) return [Object.assign({}, report, { rows: rows })];
    return parts.map(function (p) {
      return Object.assign({}, report, p, {
        rows: Array.isArray(p.rows) ? p.rows : [],
        sheetName: String(p.sheetName || "").replace(/[\\/?*[\]:]/g, "-").slice(0, 31) || undefined
      });
    });
  }

  function textWidth(value) {
    return Array.from(String(value == null ? "" : value)).reduce(function (width, ch) {
      if (/\s/.test(ch)) return width + 0.45;
      if (/[\u0600-\u06FF]/.test(ch)) return width + 1.1;
      if (/[0-9]/.test(ch)) return width + 0.65;
      return width + 0.7;
    }, 0);
  }

  function addAlertsSheet(workbook, report, rows, sheetName) {
    var sheet = workbook.addWorksheet(sheetName, {
      views: [{ rightToLeft: true, state: "frozen", ySplit: 4, showGridLines: false }],
      properties: { defaultRowHeight: 24, tabColor: { argb: "FF5B2A6B" } },
      pageSetup: {
        paperSize: 9, orientation: "landscape", fitToPage: true,
        fitToWidth: 1, fitToHeight: 0,
        margins: { left: 0.25, right: 0.25, top: 0.45, bottom: 0.45, header: 0.2, footer: 0.2 }
      }
    });
    var columns = [
      { header: "المنتج", key: "product" },
      { header: "مدة الصلاحية", key: "shelf" },
      { header: "الكمية", key: "quantity" },
      { header: "الإنتاج", key: "productionDate" },
      { header: "الانتهاء الأصلي", key: "originalExpiry" },
      { header: "بعد التمديد", key: "afterExtension" },
      { header: "العمر في الفرع", key: "ageBranch" },
      { header: "من الإنتاج", key: "ageProduction" },
      { header: "المتبقي", key: "remaining" },
      { header: "الحالة", key: "status" }
    ];
    sheet.columns = columns.map(function (c) { return { key: c.key, width: 10 }; });
    var lastColumn = "J";
    sheet.mergeCells("A1:" + lastColumn + "1");
    sheet.getCell("A1").value = reportTitle(report, "ExpiryTrack | المنتجات التي تحتاج إلى متابعة فورية");
    sheet.getCell("A1").font = { name: "Arial", size: 17, bold: true, color: { argb: "FFFFFFFF" } };
    sheet.getCell("A1").alignment = { horizontal: "right", vertical: "middle" };
    sheet.getCell("A1").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2A2330" } };
    sheet.getRow(1).height = 36;

    sheet.mergeCells("A2:" + lastColumn + "2");
    sheet.getCell("A2").value = "الفرع: " + String(report && report.branch || "—") + "    |    تاريخ التقرير: " + String(report && report.reportDate || "—");
    sheet.getCell("A2").font = { name: "Arial", size: 11, bold: true, color: { argb: "FF5B2A6B" } };
    sheet.getCell("A2").alignment = { horizontal: "right", vertical: "middle" };
    sheet.getCell("A2").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF0E6F3" } };
    sheet.getRow(2).height = 27;

    sheet.mergeCells("A3:" + lastColumn + "3");
    sheet.getCell("A3").value = "عدد الأصناف: " + rows.length + "    |    مرتبة حسب أقرب تاريخ انتهاء";
    sheet.getCell("A3").font = { name: "Arial", size: 10, color: { argb: "FF584E60" } };
    sheet.getCell("A3").alignment = { horizontal: "right", vertical: "middle" };
    sheet.getCell("A3").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFBF8FC" } };
    sheet.getRow(3).height = 25;

    var header = sheet.getRow(4);
    header.values = Array.from(columns.map(function (c) { return c.header; }));
    header.height = 30;
    header.eachCell(function (cell) {
      cell.font = { name: "Arial", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF5B2A6B" } };
      cell.border = { bottom: { style: "medium", color: { argb: "FFD8C3E0" } } };
    });

    columns.forEach(function (column, index) {
      var contentWidth = Math.max.apply(null, [textWidth(column.header)].concat(rows.map(function (r) { return textWidth(r[column.key]); })));
      sheet.getColumn(index + 1).width = Math.max(10, Math.ceil(contentWidth + 3));
    });

    var statusColors = {
      expired: { fill: "FFF9EAEC", font: "FFA6374A" },
      today: { fill: "FFFBEFE6", font: "FFB35C24" },
      critical: { fill: "FFF9F1DC", font: "FF9C7718" },
      soon: { fill: "FFF1F3E4", font: "FF596333" }
    };
    rows.forEach(function (item, index) {
      var row = sheet.addRow(Array.from(columns.map(function (c) { return String(item[c.key] == null ? "" : item[c.key]); })));
      row.height = 27;
      row.eachCell(function (cell) {
        cell.font = { name: "Arial", size: 10, color: { argb: "FF2A2330" } };
        cell.alignment = { horizontal: "center", vertical: "middle", wrapText: false };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: index % 2 ? "FFF7F3F8" : "FFFFFFFF" } };
        cell.border = { bottom: { style: "hair", color: { argb: "FFE2D9DE" } } };
      });
      var statusStyle = statusColors[item.statusKey];
      if (statusStyle) {
        [9, 10].forEach(function (colNum) {
          var cell = row.getCell(colNum);
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: statusStyle.fill } };
          cell.font = { name: "Arial", size: 10, bold: true, color: { argb: statusStyle.font } };
        });
      }
    });

    if (!rows.length) {
      sheet.mergeCells("A5:" + lastColumn + "5");
      sheet.getCell("A5").value = "لا توجد أصناف تحتاج إلى متابعة في الوقت الحالي.";
      sheet.getCell("A5").font = { name: "Arial", size: 11, color: { argb: "FF41705A" } };
      sheet.getCell("A5").alignment = { horizontal: "center", vertical: "middle" };
      sheet.getRow(5).height = 32;
    }

    sheet.autoFilter = {
      from: { row: 4, column: 1 },
      to: { row: Math.max(4, rows.length + 4), column: columns.length }
    };
    sheet.pageSetup.printArea = "A1:" + lastColumn + Math.max(5, rows.length + 4);
    sheet.pageSetup.printTitlesRow = "4:4";
  }

  function addLogSheet(workbook, report, rows, sheetName) {
    var sheet = workbook.addWorksheet(sheetName, {
      views: [{ rightToLeft: true, state: "frozen", ySplit: 4, showGridLines: false }],
      properties: { defaultRowHeight: 24, tabColor: { argb: "FF5B2A6B" } },
      pageSetup: {
        paperSize: 9, orientation: "landscape", fitToPage: true,
        fitToWidth: 1, fitToHeight: 0,
        margins: { left: 0.25, right: 0.25, top: 0.45, bottom: 0.45, header: 0.2, footer: 0.2 }
      }
    });
    var columns = [
      { header: "المنتج", key: "product" },
      { header: "الكمية", key: "quantity" },
      { header: "وحدة التخزين", key: "unit" },
      { header: "المصدر", key: "source" },
      { header: "تاريخ الاستلام", key: "receiptDate" },
      { header: "تاريخ الإنتاج", key: "productionDate" },
      { header: "مدة الصلاحية", key: "shelf" },
      { header: "أيام التمديد", key: "extensionDays" },
      { header: "الانتهاء الأصلي", key: "originalExpiry" },
      { header: "الانتهاء بعد التمديد", key: "afterExtension" },
      { header: "العمر في الفرع", key: "ageBranch" },
      { header: "العمر من الإنتاج", key: "ageProduction" },
      { header: "الأيام المتبقية", key: "remaining" },
      { header: "الحالة", key: "status" },
      { header: "ملاحظات", key: "note" }
    ];
    sheet.columns = columns.map(function (c) { return { key: c.key, width: 10 }; });
    var lastColumn = "O";
    sheet.mergeCells("A1:" + lastColumn + "1");
    sheet.getCell("A1").value = reportTitle(report, "ExpiryTrack | سجل بيانات المنتجات");
    sheet.getCell("A1").font = { name: "Arial", size: 17, bold: true, color: { argb: "FFFFFFFF" } };
    sheet.getCell("A1").alignment = { horizontal: "right", vertical: "middle" };
    sheet.getCell("A1").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2A2330" } };
    sheet.getRow(1).height = 36;

    sheet.mergeCells("A2:" + lastColumn + "2");
    sheet.getCell("A2").value = "الفرع: " + String(report && report.branch || "—") + "    |    تاريخ التقرير: " + String(report && report.reportDate || "—");
    sheet.getCell("A2").font = { name: "Arial", size: 11, bold: true, color: { argb: "FF5B2A6B" } };
    sheet.getCell("A2").alignment = { horizontal: "right", vertical: "middle" };
    sheet.getCell("A2").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF0E6F3" } };
    sheet.getRow(2).height = 27;

    sheet.mergeCells("A3:" + lastColumn + "3");
    sheet.getCell("A3").value = "عدد السجلات: " + rows.length + "    |    سجل الفرع الكامل";
    sheet.getCell("A3").font = { name: "Arial", size: 10, color: { argb: "FF584E60" } };
    sheet.getCell("A3").alignment = { horizontal: "right", vertical: "middle" };
    sheet.getCell("A3").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFBF8FC" } };
    sheet.getRow(3).height = 25;

    var header = sheet.getRow(4);
    header.values = Array.from(columns.map(function (c) { return c.header; }));
    header.height = 30;
    header.eachCell(function (cell) {
      cell.font = { name: "Arial", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF5B2A6B" } };
      cell.border = { bottom: { style: "medium", color: { argb: "FFD8C3E0" } } };
    });

    columns.forEach(function (column, index) {
      var contentWidth = Math.max.apply(null, [textWidth(column.header)].concat(rows.map(function (r) { return textWidth(r[column.key]); })));
      sheet.getColumn(index + 1).width = Math.max(10, Math.ceil(contentWidth + 3));
    });

    var statusColors = {
      expired: { fill: "FFF9EAEC", font: "FFA6374A" },
      today: { fill: "FFFBEFE6", font: "FFB35C24" },
      critical: { fill: "FFF9F1DC", font: "FF9C7718" },
      soon: { fill: "FFF1F3E4", font: "FF596333" },
      ok: { fill: "FFE9F1ED", font: "FF41705A" },
      disposed: { fill: "FFEFEDF0", font: "FF877C8F" }
    };
    rows.forEach(function (item, index) {
      var row = sheet.addRow(Array.from(columns.map(function (c) { return String(item[c.key] == null ? "" : item[c.key]); })));
      row.height = 27;
      row.eachCell(function (cell) {
        cell.font = { name: "Arial", size: 10, color: { argb: "FF2A2330" } };
        cell.alignment = { horizontal: "center", vertical: "middle", wrapText: false };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: index % 2 ? "FFF7F3F8" : "FFFFFFFF" } };
        cell.border = { bottom: { style: "hair", color: { argb: "FFE2D9DE" } } };
      });
      var statusStyle = statusColors[item.statusKey];
      if (statusStyle) {
        [13, 14].forEach(function (colNum) {
          var cell = row.getCell(colNum);
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: statusStyle.fill } };
          cell.font = { name: "Arial", size: 10, bold: true, color: { argb: statusStyle.font } };
        });
      }
    });

    if (!rows.length) {
      sheet.mergeCells("A5:" + lastColumn + "5");
      sheet.getCell("A5").value = "لا توجد سجلات لهذا الفرع.";
      sheet.getCell("A5").font = { name: "Arial", size: 11, color: { argb: "FF41705A" } };
      sheet.getCell("A5").alignment = { horizontal: "center", vertical: "middle" };
      sheet.getRow(5).height = 32;
    }

    sheet.autoFilter = {
      from: { row: 4, column: 1 },
      to: { row: Math.max(4, rows.length + 4), column: columns.length }
    };
    sheet.pageSetup.printArea = "A1:" + lastColumn + Math.max(5, rows.length + 4);
    sheet.pageSetup.printTitlesRow = "4:4";
  }

  async function saveOrShareBlob(blob, filename) {
    try {
      if (navigator.canShare && typeof File === "function") {
        var file = new File([blob], filename, { type: blob.type });
        if (navigator.canShare({ files: [file] }) && /iPhone|iPad|iPod/i.test(navigator.userAgent || "")) {
          await navigator.share({ files: [file], title: filename });
          return { ok: true, path: filename };
        }
      }
    } catch (e) {
      if (e && e.name === "AbortError") return { ok: false, canceled: true };
    }
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 6000);
    return { ok: true, path: filename };
  }

  async function exportExcelWeb(report, isLog) {
    try {
      var ExcelJS = await loadExcelJS();
      var rows = Array.isArray(report && report.rows) ? report.rows : [];
      var safeBranch = String(report && report.branch || "فرع").replace(/[<>:"/\\|?*]/g, "-");
      var prefix = safePrefix(report, isLog ? "سجل" : "تنبيهات");
      var filename = prefix + "-" + safeBranch + "-" + new Date().toISOString().slice(0, 10) + ".xlsx";

      var workbook = new ExcelJS.Workbook();
      workbook.creator = "ExpiryTrack";
      workbook.created = new Date();
      workbook.subject = isLog ? "سجل بيانات المنتجات للفرع" : "الأصناف التي تحتاج إلى متابعة فورية";

      var parts = reportParts(report, rows);
      for (var i = 0; i < parts.length; i++) {
        var part = parts[i];
        if (isLog) addLogSheet(workbook, part, part.rows, part.sheetName || "سجل البيانات");
        else addAlertsSheet(workbook, part, part.rows, part.sheetName || "تنبيهات");
      }
      var buffer = await workbook.xlsx.writeBuffer();
      var blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      return await saveOrShareBlob(blob, filename);
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  }

  function printOrPdfWeb(html, how, name) {
    return new Promise(function (resolve) {
      try {
        var safeName = String(name || "ExpiryTrack").replace(/[\\/:*?"<>|]+/g, "-").slice(0, 80);
        var frame = document.createElement("iframe");
        frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none";
        document.body.appendChild(frame);
        var doc = frame.contentWindow && frame.contentWindow.document;
        if (!doc) {
          frame.remove();
          resolve({ ok: false, error: "تعذّر تجهيز نافذة الطباعة" });
          return;
        }
        doc.open();
        doc.write(html);
        doc.close();
        var prevTitle = document.title;
        document.title = safeName;
        setTimeout(function () {
          try {
            frame.contentWindow.focus();
            frame.contentWindow.print();
            resolve({ ok: true, path: safeName + ".pdf", preview: true });
          } catch (err) {
            resolve({ ok: false, error: String(err && err.message || err) });
          } finally {
            setTimeout(function () {
              document.title = prevTitle;
              frame.remove();
            }, 2000);
          }
        }, 250);
      } catch (e) {
        resolve({ ok: false, error: String(e && e.message || e) });
      }
    });
  }

  window.morsadWebHost = {
    kind: "web",
    version: "3.8.1",
    exportAlertsXlsx: function (report) { return exportExcelWeb(report, false); },
    exportLogXlsx: function (report) { return exportExcelWeb(report, true); },
    docOut: function (html, how, name, opts) { return printOrPdfWeb(html, how, name, opts); }
  };
})();
