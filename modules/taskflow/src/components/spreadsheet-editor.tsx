import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Modal, TextInput } from '@/components/ui';
import { Icon } from '@/components/Icons';
import {
  cellKey,
  colIndexToName,
  coordToA1,
  createDefaultSheet,
  evaluateFormula,
  exportSpreadsheetToCsv,
  exportSpreadsheetToXlsx,
  getCellDisplayValue,
  parseCellKey,
  type SpreadsheetCell,
  type SpreadsheetDocument,
  type SpreadsheetMerge,
  type SpreadsheetSheet,
} from '@/services/spreadsheet-service';

export interface SpreadsheetEditorProps {
  document: SpreadsheetDocument;
  onSave: (doc: SpreadsheetDocument) => Promise<void>;
  onClose: () => void;
  readOnly?: boolean;
}

interface CellCoord {
  r: number;
  c: number;
}

export function SpreadsheetEditor({
  document: initialDoc,
  onSave,
  onClose,
  readOnly = false,
}: SpreadsheetEditorProps) {
  const [doc, setDoc] = useState<SpreadsheetDocument>(initialDoc);
  const [activeSheetIdx, setActiveSheetIdx] = useState<number>(
    initialDoc.activeSheetIndex || 0,
  );
  const [selectedCoord, setSelectedCoord] = useState<CellCoord>({ r: 0, c: 0 });
  const [selectionRange, setSelectionRange] = useState<{
    start: CellCoord;
    end: CellCoord;
  } | null>(null);
  const [isSelecting, setIsSelecting] = useState(false);

  // وضع ملء الشاشة الكامل (مثل إكسيل المكتبي)
  const [isFullscreen, setIsFullscreen] = useState(true);

  // حالة تحرير الخلية المباشر
  const [isEditingCell, setIsEditingCell] = useState(false);
  const [cellEditValue, setCellEditValue] = useState('');
  const [initialCellEditValue, setInitialCellEditValue] = useState('');

  // شريط الصيغة
  const [formulaInputValue, setFormulaInputValue] = useState('');

  // فرشاة التنسيق (Format Painter)
  const [formatPainterStyle, setFormatPainterStyle] = useState<
    Partial<SpreadsheetCell> | null
  >(null);

  // حالة الحفظ
  const [saving, setSaving] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  // نافذة إعادة تسمية الورقة
  const [renameSheetModal, setRenameSheetModal] = useState<{
    open: boolean;
    sheetIdx: number;
    name: string;
  }>({ open: false, sheetIdx: 0, name: '' });

  // سجل التراجع والإعادة (Undo / Redo History Stack)
  const historyRef = useRef<SpreadsheetDocument[]>([
    JSON.parse(JSON.stringify(initialDoc)),
  ]);
  const historyIdxRef = useRef<number>(0);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const updateCanUndoRedo = useCallback(() => {
    setCanUndo(historyIdxRef.current > 0);
    setCanRedo(historyIdxRef.current < historyRef.current.length - 1);
  }, []);

  const pushHistory = useCallback(
    (nextDoc: SpreadsheetDocument) => {
      const currentIdx = historyIdxRef.current;
      const newHist = historyRef.current.slice(0, currentIdx + 1);
      newHist.push(JSON.parse(JSON.stringify(nextDoc)));
      if (newHist.length > 60) newHist.shift();
      historyRef.current = newHist;
      historyIdxRef.current = newHist.length - 1;
      updateCanUndoRedo();
    },
    [updateCanUndoRedo],
  );

  const handleUndo = useCallback(() => {
    if (historyIdxRef.current > 0) {
      historyIdxRef.current -= 1;
      const prevDoc = JSON.parse(
        JSON.stringify(historyRef.current[historyIdxRef.current]),
      ) as SpreadsheetDocument;
      setDoc(prevDoc);
      setIsEditingCell(false);
      setHasUnsavedChanges(true);
      updateCanUndoRedo();
    }
  }, [updateCanUndoRedo]);

  const handleRedo = useCallback(() => {
    if (historyIdxRef.current < historyRef.current.length - 1) {
      historyIdxRef.current += 1;
      const nextDoc = JSON.parse(
        JSON.stringify(historyRef.current[historyIdxRef.current]),
      ) as SpreadsheetDocument;
      setDoc(nextDoc);
      setIsEditingCell(false);
      setHasUnsavedChanges(true);
      updateCanUndoRedo();
    }
  }, [updateCanUndoRedo]);

  // الورقة النشطة الحالية
  const currentSheet = useMemo<SpreadsheetSheet>(() => {
    return (
      doc.sheets[activeSheetIdx] || doc.sheets[0] || createDefaultSheet('ورقة 1')
    );
  }, [doc.sheets, activeSheetIdx]);

  const activeCellKey = cellKey(selectedCoord.r, selectedCoord.c);
  const activeCellObj = currentSheet.cells[activeCellKey];

  // مزامنة قيمة شريط الصيغة عند تغيير الخلية المحددة
  useEffect(() => {
    const raw = activeCellObj?.formula || activeCellObj?.value || '';
    setFormulaInputValue(raw);
    setCellEditValue(raw);
  }, [activeCellKey, activeCellObj]);

  // تحديث الورقة النشطة داخل المستند مع حفظ السجل
  const updateCurrentSheet = useCallback(
    (updater: (sheet: SpreadsheetSheet) => SpreadsheetSheet) => {
      setDoc((prevDoc) => {
        const nextSheets = [...prevDoc.sheets];
        const updated = updater(nextSheets[activeSheetIdx] || nextSheets[0]);
        nextSheets[activeSheetIdx] = updated;
        const nextDoc = {
          ...prevDoc,
          sheets: nextSheets,
        };
        pushHistory(nextDoc);
        return nextDoc;
      });
      setHasUnsavedChanges(true);
    },
    [activeSheetIdx, pushHistory],
  );

  // تحديث قيمة الخلية الحالية
  const commitCellValue = useCallback(
    (val: string) => {
      const trimmed = val;
      const key = cellKey(selectedCoord.r, selectedCoord.c);
      const existing = currentSheet.cells[key] || { value: '' };
      const oldVal = existing.formula || existing.value || '';

      if (oldVal === trimmed) {
        setIsEditingCell(false);
        return;
      }

      updateCurrentSheet((sheet) => {
        const nextCells = { ...sheet.cells };
        if (trimmed.startsWith('=')) {
          nextCells[key] = {
            ...existing,
            formula: trimmed,
            value: evaluateFormula(trimmed, nextCells),
          };
        } else {
          nextCells[key] = {
            ...existing,
            formula: undefined,
            value: trimmed,
          };
        }
        return {
          ...sheet,
          cells: nextCells,
        };
      });
      setIsEditingCell(false);
    },
    [selectedCoord, currentSheet.cells, updateCurrentSheet],
  );

  // بدء تحرير الخلية
  const startCellEdit = useCallback(
    (initialVal?: string) => {
      if (readOnly) return;
      const currentVal = activeCellObj?.formula || activeCellObj?.value || '';
      setInitialCellEditValue(currentVal);
      const newVal = initialVal !== undefined ? initialVal : currentVal;
      setCellEditValue(newVal);
      setFormulaInputValue(newVal);
      setIsEditingCell(true);
    },
    [readOnly, activeCellObj],
  );

  // مسح محتوى الخلايا المحددة (Delete / Backspace)
  const handleClearSelectedCells = useCallback(() => {
    if (readOnly) return;
    const targetCoords: CellCoord[] = [];
    if (selectionRange) {
      const minR = Math.min(selectionRange.start.r, selectionRange.end.r);
      const maxR = Math.max(selectionRange.start.r, selectionRange.end.r);
      const minC = Math.min(selectionRange.start.c, selectionRange.end.c);
      const maxC = Math.max(selectionRange.start.c, selectionRange.end.c);
      for (let r = minR; r <= maxR; r++) {
        for (let c = minC; c <= maxC; c++) {
          targetCoords.push({ r, c });
        }
      }
    } else {
      targetCoords.push(selectedCoord);
    }

    updateCurrentSheet((sheet) => {
      const nextCells = { ...sheet.cells };
      let changed = false;
      for (const coord of targetCoords) {
        const key = cellKey(coord.r, coord.c);
        if (nextCells[key]?.value || nextCells[key]?.formula) {
          nextCells[key] = { ...nextCells[key], value: '', formula: undefined };
          changed = true;
        }
      }
      return changed ? { ...sheet, cells: nextCells } : sheet;
    });
  }, [readOnly, selectionRange, selectedCoord, updateCurrentSheet]);

  // تطبيق تنسيق على الخلية المحددة أو النطاق المحدد
  const applyCellStyle = useCallback(
    (stylePatch: Partial<SpreadsheetCell>) => {
      if (readOnly) return;
      updateCurrentSheet((sheet) => {
        const nextCells = { ...sheet.cells };

        const targetCoords: CellCoord[] = [];
        if (selectionRange) {
          const minR = Math.min(selectionRange.start.r, selectionRange.end.r);
          const maxR = Math.max(selectionRange.start.r, selectionRange.end.r);
          const minC = Math.min(selectionRange.start.c, selectionRange.end.c);
          const maxC = Math.max(selectionRange.start.c, selectionRange.end.c);
          for (let r = minR; r <= maxR; r++) {
            for (let c = minC; c <= maxC; c++) {
              targetCoords.push({ r, c });
            }
          }
        } else {
          targetCoords.push(selectedCoord);
        }

        for (const coord of targetCoords) {
          const key = cellKey(coord.r, coord.c);
          const cell = nextCells[key] || { value: '' };
          nextCells[key] = {
            ...cell,
            ...stylePatch,
          };
        }

        return {
          ...sheet,
          cells: nextCells,
        };
      });
    },
    [readOnly, selectionRange, selectedCoord, updateCurrentSheet],
  );

  // دمج / فك دمج الخلايا
  const handleToggleMerge = () => {
    if (readOnly || !selectionRange) return;
    const minR = Math.min(selectionRange.start.r, selectionRange.end.r);
    const maxR = Math.max(selectionRange.start.r, selectionRange.end.r);
    const minC = Math.min(selectionRange.start.c, selectionRange.end.c);
    const maxC = Math.max(selectionRange.start.c, selectionRange.end.c);

    if (minR === maxR && minC === maxC) return; // خلية واحدة فقط

    updateCurrentSheet((sheet) => {
      const existingMerges = sheet.merges || [];
      const alreadyMergedIdx = existingMerges.findIndex(
        (m) =>
          m.s.r === minR && m.s.c === minC && m.e.r === maxR && m.e.c === maxC,
      );

      if (alreadyMergedIdx >= 0) {
        const nextMerges = existingMerges.filter((_, idx) => idx !== alreadyMergedIdx);
        return { ...sheet, merges: nextMerges };
      } else {
        const newMerge: SpreadsheetMerge = {
          s: { r: minR, c: minC },
          e: { r: maxR, c: maxC },
        };
        return {
          ...sheet,
          merges: [...existingMerges, newMerge],
        };
      }
    });
  };

  // نسخ التنسيق (فرشاة التنسيق)
  const handleFormatPainter = () => {
    if (!activeCellObj) return;
    setFormatPainterStyle({
      bold: activeCellObj.bold,
      italic: activeCellObj.italic,
      underline: activeCellObj.underline,
      strike: activeCellObj.strike,
      color: activeCellObj.color,
      bgColor: activeCellObj.bgColor,
      fontSize: activeCellObj.fontSize,
      fontFamily: activeCellObj.fontFamily,
      align: activeCellObj.align,
      valign: activeCellObj.valign,
      wrap: activeCellObj.wrap,
      border: activeCellObj.border,
    });
  };

  // إزالة التنسيق
  const handleClearFormat = () => {
    applyCellStyle({
      bold: false,
      italic: false,
      underline: false,
      strike: false,
      color: undefined,
      bgColor: undefined,
      fontSize: undefined,
      fontFamily: undefined,
      align: undefined,
      valign: undefined,
      wrap: false,
      border: undefined,
    });
  };

  // إضافة صف
  const handleAddRow = (offset: number) => {
    updateCurrentSheet((sheet) => {
      const targetRow = selectedCoord.r + offset;
      const nextCells: Record<string, SpreadsheetCell> = {};

      for (const [key, cell] of Object.entries(sheet.cells)) {
        const { r, c } = parseCellKey(key);
        if (r >= targetRow) {
          nextCells[cellKey(r + 1, c)] = cell;
        } else {
          nextCells[key] = cell;
        }
      }

      return {
        ...sheet,
        rowCount: sheet.rowCount + 1,
        cells: nextCells,
      };
    });
  };

  // حذف الصف الحالي
  const handleDeleteRow = () => {
    if (currentSheet.rowCount <= 1) return;
    updateCurrentSheet((sheet) => {
      const targetRow = selectedCoord.r;
      const nextCells: Record<string, SpreadsheetCell> = {};

      for (const [key, cell] of Object.entries(sheet.cells)) {
        const { r, c } = parseCellKey(key);
        if (r === targetRow) continue;
        if (r > targetRow) {
          nextCells[cellKey(r - 1, c)] = cell;
        } else {
          nextCells[key] = cell;
        }
      }

      return {
        ...sheet,
        rowCount: Math.max(sheet.rowCount - 1, 1),
        cells: nextCells,
      };
    });
  };

  // إضافة عمود
  const handleAddColumn = (offset: number) => {
    updateCurrentSheet((sheet) => {
      const targetCol = selectedCoord.c + offset;
      const nextCells: Record<string, SpreadsheetCell> = {};

      for (const [key, cell] of Object.entries(sheet.cells)) {
        const { r, c } = parseCellKey(key);
        if (c >= targetCol) {
          nextCells[cellKey(r, c + 1)] = cell;
        } else {
          nextCells[key] = cell;
        }
      }

      return {
        ...sheet,
        colCount: sheet.colCount + 1,
        cells: nextCells,
      };
    });
  };

  // حذف العمود الحالي
  const handleDeleteColumn = () => {
    if (currentSheet.colCount <= 1) return;
    updateCurrentSheet((sheet) => {
      const targetCol = selectedCoord.c;
      const nextCells: Record<string, SpreadsheetCell> = {};

      for (const [key, cell] of Object.entries(sheet.cells)) {
        const { r, c } = parseCellKey(key);
        if (c === targetCol) continue;
        if (c > targetCol) {
          nextCells[cellKey(r, c - 1)] = cell;
        } else {
          nextCells[key] = cell;
        }
      }

      return {
        ...sheet,
        colCount: Math.max(sheet.colCount - 1, 1),
        cells: nextCells,
      };
    });
  };

  // إدراج صيغة سريعة (SUM, AVERAGE, إلخ)
  const handleInsertQuickFormula = (funcName: string) => {
    let rangeA1 = '';
    if (selectionRange) {
      const minR = Math.min(selectionRange.start.r, selectionRange.end.r);
      const maxR = Math.max(selectionRange.start.r, selectionRange.end.r);
      const minC = Math.min(selectionRange.start.c, selectionRange.end.c);
      const maxC = Math.max(selectionRange.start.c, selectionRange.end.c);
      rangeA1 = `${coordToA1(minR, minC)}:${coordToA1(maxR, maxC)}`;
    } else {
      const r = selectedCoord.r;
      const c = selectedCoord.c;
      if (r > 0) {
        rangeA1 = `${coordToA1(0, c)}:${coordToA1(r - 1, c)}`;
      } else {
        rangeA1 = coordToA1(r, c);
      }
    }
    const formulaStr = `=${funcName}(${rangeA1})`;
    setFormulaInputValue(formulaStr);
    commitCellValue(formulaStr);
  };

  // حفظ المستند
  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave({
        ...doc,
        activeSheetIndex: activeSheetIdx,
      });
      setHasUnsavedChanges(false);
    } finally {
      setSaving(false);
    }
  };

  // تصدير XLSX
  const handleExportXlsx = () => {
    const bytes = exportSpreadsheetToXlsx(doc);
    const blob = new Blob([bytes as BlobPart], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = window.document.createElement('a');
    a.href = url;
    a.download = `${doc.title || 'جدول-بيانات'}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // تصدير CSV
  const handleExportCsv = () => {
    const csvContent = exportSpreadsheetToCsv(currentSheet);
    const blob = new Blob(['\uFEFF' + csvContent], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = window.document.createElement('a');
    a.href = url;
    a.download = `${doc.title || 'جدول-بيانات'}-${currentSheet.name}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // طباعة
  const handlePrint = () => {
    window.print();
  };

  // إضافة ورقة عمل جديدة
  const handleAddSheet = () => {
    const newIdx = doc.sheets.length + 1;
    const newSheet = createDefaultSheet(`ورقة ${newIdx}`);
    const nextDoc = {
      ...doc,
      sheets: [...doc.sheets, newSheet],
    };
    pushHistory(nextDoc);
    setDoc(nextDoc);
    setActiveSheetIdx(doc.sheets.length);
    setHasUnsavedChanges(true);
  };

  // حذف الورقة الحالية
  const handleDeleteSheet = (idx: number) => {
    if (doc.sheets.length <= 1) return;
    const nextSheets = doc.sheets.filter((_, i) => i !== idx);
    const nextDoc = {
      ...doc,
      sheets: nextSheets,
    };
    pushHistory(nextDoc);
    setDoc(nextDoc);
    setActiveSheetIdx((prev) => Math.max(0, prev - 1));
    setHasUnsavedChanges(true);
  };

  // تأكيد إعادة تسمية الورقة
  const handleConfirmRenameSheet = () => {
    const newName = renameSheetModal.name.trim();
    if (!newName) return;
    const nextSheets = [...doc.sheets];
    if (nextSheets[renameSheetModal.sheetIdx]) {
      nextSheets[renameSheetModal.sheetIdx] = {
        ...nextSheets[renameSheetModal.sheetIdx],
        name: newName,
      };
    }
    const nextDoc = { ...doc, sheets: nextSheets };
    pushHistory(nextDoc);
    setDoc(nextDoc);
    setRenameSheetModal({ open: false, sheetIdx: 0, name: '' });
    setHasUnsavedChanges(true);
  };

  // معالجة اختصارات لوحة المفاتيح الشاملة (Ctrl+Z, Ctrl+Y, Arrows, Enter, Tab, Delete, F2, Esc)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // استثناء إذا كان المستخدم يكتب في نافذة إعادة تسمية الورقة أو اسم الجدول
      const target = e.target as HTMLElement | null;
      if (
        target?.tagName === 'INPUT' &&
        target.id !== 'cell-inline-input' &&
        target.id !== 'formula-bar-input'
      ) {
        return;
      }

      // التحقق من مفاتيح Z و Y في اللغتين الإنجليزية والعربية
      const isZ =
        e.code === 'KeyZ' || e.key.toLowerCase() === 'z' || e.key === 'ئ';
      const isY =
        e.code === 'KeyY' || e.key.toLowerCase() === 'y' || e.key === 'إ';
      const isCtrlOrCmd = e.ctrlKey || e.metaKey;

      // 1. تراجع (Ctrl+Z)
      if (isCtrlOrCmd && !e.shiftKey && isZ) {
        e.preventDefault();
        if (isEditingCell) {
          // إلغاء ما تم كتابته بالخلية والرجوع فوراً
          setCellEditValue(initialCellEditValue);
          setFormulaInputValue(initialCellEditValue);
          setIsEditingCell(false);
        } else {
          handleUndo();
        }
        return;
      }

      // 2. إعادة (Ctrl+Y أو Ctrl+Shift+Z)
      if ((isCtrlOrCmd && isY) || (isCtrlOrCmd && e.shiftKey && isZ)) {
        e.preventDefault();
        handleRedo();
        return;
      }

      // إذا كان يحرر الخلية حالياً
      if (isEditingCell) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setCellEditValue(initialCellEditValue);
          setFormulaInputValue(initialCellEditValue);
          setIsEditingCell(false);
        } else if (e.key === 'Enter') {
          e.preventDefault();
          commitCellValue(cellEditValue);
          if (!e.shiftKey) {
            setSelectedCoord((prev) => ({
              ...prev,
              r: Math.min(currentSheet.rowCount - 1, prev.r + 1),
            }));
          } else {
            setSelectedCoord((prev) => ({
              ...prev,
              r: Math.max(0, prev.r - 1),
            }));
          }
        } else if (e.key === 'Tab') {
          e.preventDefault();
          commitCellValue(cellEditValue);
          if (!e.shiftKey) {
            setSelectedCoord((prev) => ({
              ...prev,
              c: Math.min(currentSheet.colCount - 1, prev.c + 1),
            }));
          } else {
            setSelectedCoord((prev) => ({
              ...prev,
              c: Math.max(0, prev.c - 1),
            }));
          }
        }
        return;
      }

      // في وضع تصفح واختيار الخلايا (ليس تحرير نشط):
      // F2: بدء التحرير
      if (e.key === 'F2') {
        e.preventDefault();
        startCellEdit();
        return;
      }

      // Delete أو Backspace: مسح محتوى الخلية أو النطاق
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        handleClearSelectedCells();
        return;
      }

      // التنقل بالأسهم (Excel Navigation)
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedCoord((prev) => ({ ...prev, r: Math.max(0, prev.r - 1) }));
        setSelectionRange(null);
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedCoord((prev) => ({
          ...prev,
          r: Math.min(currentSheet.rowCount - 1, prev.r + 1),
        }));
        setSelectionRange(null);
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        // في RTL، السهم الأيمن يعيدنا للأعمدة الأولى (c - 1)
        setSelectedCoord((prev) => ({ ...prev, c: Math.max(0, prev.c - 1) }));
        setSelectionRange(null);
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        // في RTL، السهم الأيسر ينقلنا للعمود التالي (c + 1)
        setSelectedCoord((prev) => ({
          ...prev,
          c: Math.min(currentSheet.colCount - 1, prev.c + 1),
        }));
        setSelectionRange(null);
        return;
      }

      // Enter للتنقل للأسفل
      if (e.key === 'Enter') {
        e.preventDefault();
        if (e.shiftKey) {
          setSelectedCoord((prev) => ({ ...prev, r: Math.max(0, prev.r - 1) }));
        } else {
          setSelectedCoord((prev) => ({
            ...prev,
            r: Math.min(currentSheet.rowCount - 1, prev.r + 1),
          }));
        }
        setSelectionRange(null);
        return;
      }

      // Tab للتنقل بين الأعمدة
      if (e.key === 'Tab') {
        e.preventDefault();
        if (e.shiftKey) {
          setSelectedCoord((prev) => ({ ...prev, c: Math.max(0, prev.c - 1) }));
        } else {
          setSelectedCoord((prev) => ({
            ...prev,
            c: Math.min(currentSheet.colCount - 1, prev.c + 1),
          }));
        }
        setSelectionRange(null);
        return;
      }

      // الكتابة المباشرة: أي حرف أو رقم يبدأ التحرير فوراً مثل إكسيل الحقيقي
      if (
        !readOnly &&
        e.key.length === 1 &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        startCellEdit(e.key);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isEditingCell,
    handleUndo,
    handleRedo,
    initialCellEditValue,
    cellEditValue,
    commitCellValue,
    startCellEdit,
    handleClearSelectedCells,
    currentSheet.rowCount,
    currentSheet.colCount,
    readOnly,
  ]);

  // فحص ما إذا كانت الخلية مخفية بفعل الدمج
  const isCellCoveredByMerge = (r: number, c: number): boolean => {
    if (!currentSheet.merges) return false;
    for (const m of currentSheet.merges) {
      if (r >= m.s.r && r <= m.e.r && c >= m.s.c && c <= m.e.c) {
        if (r === m.s.r && c === m.s.c) return false;
        return true;
      }
    }
    return false;
  };

  // الحصول على نطاق الخلية المدمجة
  const getCellMergeSpan = (
    r: number,
    c: number,
  ): { rowSpan: number; colSpan: number } | null => {
    if (!currentSheet.merges) return null;
    for (const m of currentSheet.merges) {
      if (r === m.s.r && c === m.s.c) {
        return {
          rowSpan: m.e.r - m.s.r + 1,
          colSpan: m.e.c - m.s.c + 1,
        };
      }
    }
    return null;
  };

  // معالجة النقر على الخلية
  const handleCellClick = (r: number, c: number) => {
    setSelectedCoord({ r, c });
    setSelectionRange(null);

    // تطبيق فرشاة التنسيق إن كانت نشطة
    if (formatPainterStyle) {
      applyCellStyle(formatPainterStyle);
      setFormatPainterStyle(null);
    }
  };

  return (
    <div
      className="spreadsheet-editor-container"
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: isFullscreen ? '100vw' : '96vw',
        maxWidth: isFullscreen ? '100vw' : 1600,
        height: isFullscreen ? '100vh' : '92vh',
        backgroundColor: 'var(--surface, #ffffff)',
        color: 'var(--text, #0f172a)',
        borderRadius: isFullscreen ? 0 : 12,
        boxShadow: isFullscreen ? 'none' : '0 25px 50px -12px rgba(0,0,0,0.45)',
        overflow: 'hidden',
        border: isFullscreen ? 'none' : '1px solid var(--border)',
        fontFamily: 'inherit',
      }}
    >
      {/* 1. الشريط العلوي العام (خلفية صلبة غير شفافة إطلاقاً) */}
      <div
        className="no-print"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '10px 16px',
          borderBottom: '1px solid var(--border)',
          backgroundColor: 'var(--surface, #ffffff)',
          color: 'var(--text)',
          gap: 12,
          flexWrap: 'wrap',
          zIndex: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={onClose}
            title="رجوع / إغلاق"
          >
            <Icon name="arrow-right" size={18} />
          </button>

          <span
            style={{
              backgroundColor: '#107c41',
              color: '#ffffff',
              fontWeight: 800,
              fontSize: 12,
              padding: '4px 8px',
              borderRadius: 6,
              letterSpacing: '0.04em',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              userSelect: 'none',
            }}
          >
            <Icon name="grid" size={14} /> EXCEL
          </span>

          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <input
              type="text"
              value={doc.title}
              disabled={readOnly}
              onChange={(e) => {
                setDoc((prev) => ({ ...prev, title: e.target.value }));
                setHasUnsavedChanges(true);
              }}
              style={{
                fontSize: 16,
                fontWeight: 700,
                border: 'none',
                background: 'transparent',
                outline: 'none',
                color: 'var(--text)',
                padding: '2px 4px',
              }}
              placeholder="عنوان جدول البيانات..."
            />
            <span className="tiny muted" style={{ paddingRight: 4 }}>
              {doc.sourceType === 'excel'
                ? 'مستند Excel تفاعلي'
                : doc.sourceType === 'pdf'
                  ? 'مستند مستخرج من PDF'
                  : 'جدول بيانات متقدم'}{' '}
              {hasUnsavedChanges ? '• (تغييرات غير محفوظة)' : '• محفوظ'}
            </span>
          </div>
        </div>

        {/* أزرار ملء الشاشة، الحفظ، التصدير والطباعة */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsFullscreen((prev) => !prev)}
            title={isFullscreen ? 'تصغير الشاشة' : 'ملء الشاشة بالكامل (Fullscreen)'}
          >
            <Icon name={isFullscreen ? 'minimize' : 'maximize'} size={15} />
            {isFullscreen ? 'تصغير' : 'ملء الشاشة'}
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleExportXlsx}
            title="تنزيل بصيغة Excel"
          >
            <Icon name="download" size={15} /> إكسيل (XLSX)
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleExportCsv}
            title="تنزيل بصيغة CSV"
          >
            <Icon name="file" size={15} /> CSV
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handlePrint}
            title="طباعة الجدول"
          >
            <Icon name="external" size={15} /> طباعة
          </Button>

          {!readOnly && (
            <Button
              variant="primary"
              size="sm"
              loading={saving}
              disabled={!hasUnsavedChanges}
              onClick={handleSave}
              title="حفظ التعديلات (Ctrl+S)"
            >
              <Icon name="check" size={15} />{' '}
              {hasUnsavedChanges ? 'حفظ التعديلات' : 'تم الحفظ'}
            </Button>
          )}
        </div>
      </div>

      {/* 2. شريط أدوات التنسيق (Excel-Like Toolbar مع التراجع والإعادة) */}
      {!readOnly && (
        <div
          className="no-print"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            padding: '8px 14px',
            backgroundColor: 'var(--surface-2, #f8fafc)',
            borderBottom: '1px solid var(--border)',
            color: 'var(--text)',
            zIndex: 9,
          }}
        >
          {/* الصف الأول من الأدوات: تراجع، إعادة، خطوط، ألوان، محاذاة، دمج */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            {/* تراجع وإعادة (Undo / Redo) */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                disabled={!canUndo}
                onClick={handleUndo}
                title="تراجع (Ctrl+Z)"
                style={{
                  minWidth: 32,
                  height: 32,
                  padding: 0,
                  opacity: canUndo ? 1 : 0.4,
                }}
              >
                <Icon name="undo" size={16} />
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                disabled={!canRedo}
                onClick={handleRedo}
                title="إعادة (Ctrl+Y)"
                style={{
                  minWidth: 32,
                  height: 32,
                  padding: 0,
                  opacity: canRedo ? 1 : 0.4,
                }}
              >
                <Icon name="redo" size={16} />
              </button>
            </div>

            <div
              style={{
                width: 1,
                height: 20,
                backgroundColor: 'var(--border)',
                margin: '0 4px',
              }}
            />

            {/* اختيار نوع الخط */}
            <select
              className="select"
              style={{
                height: 32,
                fontSize: 13,
                padding: '2px 8px',
                backgroundColor: 'var(--surface, #ffffff)',
                color: 'var(--text)',
                border: '1px solid var(--border)',
              }}
              value={activeCellObj?.fontFamily || ''}
              onChange={(e) => applyCellStyle({ fontFamily: e.target.value })}
            >
              <option value="">خط النظام</option>
              <option value="Cairo, sans-serif">Cairo</option>
              <option value="Tajawal, sans-serif">Tajawal</option>
              <option value="Arial, sans-serif">Arial</option>
              <option value="'Courier New', monospace">Courier</option>
            </select>

            {/* حجم الخط */}
            <select
              className="select"
              style={{
                height: 32,
                fontSize: 13,
                width: 64,
                padding: '2px 6px',
                backgroundColor: 'var(--surface, #ffffff)',
                color: 'var(--text)',
                border: '1px solid var(--border)',
              }}
              value={activeCellObj?.fontSize || 13}
              onChange={(e) =>
                applyCellStyle({ fontSize: parseInt(e.target.value, 10) })
              }
            >
              {[10, 11, 12, 13, 14, 16, 18, 20, 24].map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>

            <div
              style={{
                width: 1,
                height: 20,
                backgroundColor: 'var(--border)',
                margin: '0 4px',
              }}
            />

            {/* أدوات تنسيق النص: عريض، مائل، تسطير، شطب */}
            <button
              type="button"
              className={`btn btn-sm ${activeCellObj?.bold ? 'btn-primary' : 'btn-ghost'}`}
              style={{ fontWeight: 800, minWidth: 32, height: 32, padding: 0 }}
              onClick={() => applyCellStyle({ bold: !activeCellObj?.bold })}
              title="عريض (Bold)"
            >
              B
            </button>
            <button
              type="button"
              className={`btn btn-sm ${activeCellObj?.italic ? 'btn-primary' : 'btn-ghost'}`}
              style={{ fontStyle: 'italic', minWidth: 32, height: 32, padding: 0 }}
              onClick={() => applyCellStyle({ italic: !activeCellObj?.italic })}
              title="مائل (Italic)"
            >
              I
            </button>
            <button
              type="button"
              className={`btn btn-sm ${activeCellObj?.underline ? 'btn-primary' : 'btn-ghost'}`}
              style={{
                textDecoration: 'underline',
                minWidth: 32,
                height: 32,
                padding: 0,
              }}
              onClick={() =>
                applyCellStyle({ underline: !activeCellObj?.underline })
              }
              title="تسطير (Underline)"
            >
              U
            </button>
            <button
              type="button"
              className={`btn btn-sm ${activeCellObj?.strike ? 'btn-primary' : 'btn-ghost'}`}
              style={{
                textDecoration: 'line-through',
                minWidth: 32,
                height: 32,
                padding: 0,
              }}
              onClick={() => applyCellStyle({ strike: !activeCellObj?.strike })}
              title="يتوسطه خط (Strikethrough)"
            >
              S
            </button>

            <div
              style={{
                width: 1,
                height: 20,
                backgroundColor: 'var(--border)',
                margin: '0 4px',
              }}
            />

            {/* منتقي لون النص */}
            <label
              title="لون الخط"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
                fontSize: 12,
                border: '1px solid var(--border)',
                borderRadius: 6,
                padding: '2px 8px',
                height: 32,
                backgroundColor: 'var(--surface, #ffffff)',
              }}
            >
              <span
                style={{
                  fontWeight: 700,
                  color: activeCellObj?.color || 'var(--text)',
                }}
              >
                A
              </span>
              <input
                type="color"
                value={activeCellObj?.color || '#000000'}
                onChange={(e) => applyCellStyle({ color: e.target.value })}
                style={{
                  width: 20,
                  height: 20,
                  border: 'none',
                  background: 'transparent',
                  cursor: 'pointer',
                  padding: 0,
                }}
              />
            </label>

            {/* منتقي لون الخلفية */}
            <label
              title="لون خلفية الخلية"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
                fontSize: 12,
                border: '1px solid var(--border)',
                borderRadius: 6,
                padding: '2px 8px',
                height: 32,
                backgroundColor: 'var(--surface, #ffffff)',
              }}
            >
              <span
                style={{
                  width: 14,
                  height: 14,
                  backgroundColor: activeCellObj?.bgColor || '#ffffff',
                  border: '1px solid #ccc',
                  borderRadius: 3,
                }}
              />
              <input
                type="color"
                value={activeCellObj?.bgColor || '#ffffff'}
                onChange={(e) => applyCellStyle({ bgColor: e.target.value })}
                style={{
                  width: 20,
                  height: 20,
                  border: 'none',
                  background: 'transparent',
                  cursor: 'pointer',
                  padding: 0,
                }}
              />
            </label>

            <div
              style={{
                width: 1,
                height: 20,
                backgroundColor: 'var(--border)',
                margin: '0 4px',
              }}
            />

            {/* المحاذاة الأفقية: يمين، وسط، يسار */}
            <button
              type="button"
              className={`btn btn-sm ${activeCellObj?.align === 'right' || !activeCellObj?.align ? 'btn-primary' : 'btn-ghost'}`}
              style={{ minWidth: 32, height: 32, padding: 0 }}
              onClick={() => applyCellStyle({ align: 'right' })}
              title="محاذاة لليمين"
            >
              →
            </button>
            <button
              type="button"
              className={`btn btn-sm ${activeCellObj?.align === 'center' ? 'btn-primary' : 'btn-ghost'}`}
              style={{ minWidth: 32, height: 32, padding: 0 }}
              onClick={() => applyCellStyle({ align: 'center' })}
              title="توسيط"
            >
              ↔
            </button>
            <button
              type="button"
              className={`btn btn-sm ${activeCellObj?.align === 'left' ? 'btn-primary' : 'btn-ghost'}`}
              style={{ minWidth: 32, height: 32, padding: 0 }}
              onClick={() => applyCellStyle({ align: 'left' })}
              title="محاذاة لليسار"
            >
              ←
            </button>

            <div
              style={{
                width: 1,
                height: 20,
                backgroundColor: 'var(--border)',
                margin: '0 4px',
              }}
            />

            {/* دمج الخلايا */}
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              style={{ height: 32, fontSize: 12, padding: '0 8px' }}
              onClick={handleToggleMerge}
              title="دمج الخلايا المحددة أو فك دمجها"
            >
              <Icon name="layers" size={14} /> دمج / فك الدمج
            </button>

            {/* التفاف النص */}
            <button
              type="button"
              className={`btn btn-sm ${activeCellObj?.wrap ? 'btn-primary' : 'btn-ghost'}`}
              style={{ height: 32, fontSize: 12, padding: '0 8px' }}
              onClick={() => applyCellStyle({ wrap: !activeCellObj?.wrap })}
              title="التفاف النص تلقائياً"
            >
              التفاف
            </button>

            {/* فرشاة التنسيق */}
            <button
              type="button"
              className={`btn btn-sm ${formatPainterStyle ? 'btn-primary' : 'btn-ghost'}`}
              style={{ height: 32, fontSize: 12, padding: '0 8px' }}
              onClick={handleFormatPainter}
              title="نسخ تنسيق الخلية وتطبيقه على خلية أخرى"
            >
              فرشاة التنسيق
            </button>

            {/* مسح التنسيق */}
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              style={{ height: 32, fontSize: 12, padding: '0 8px' }}
              onClick={handleClearFormat}
              title="مسح كافة تنسيقات الخلية"
            >
              مسح التنسيق
            </button>
          </div>

          {/* الصف الثاني من الأدوات: صفوف، أعمدة، صيغ سريعة */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            <span className="tiny muted">صفوف وأعمدة:</span>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              style={{ height: 28, fontSize: 11, padding: '0 6px' }}
              onClick={() => handleAddRow(0)}
              title="إضافة صف للأعلى"
            >
              + صف للأعلى
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              style={{ height: 28, fontSize: 11, padding: '0 6px' }}
              onClick={() => handleAddRow(1)}
              title="إضافة صف للأسفل"
            >
              + صف للأسفل
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              style={{ height: 28, fontSize: 11, padding: '0 6px' }}
              onClick={handleDeleteRow}
              title="حذف الصف المحدد"
            >
              - حذف صف
            </button>

            <div
              style={{
                width: 1,
                height: 16,
                backgroundColor: 'var(--border)',
                margin: '0 4px',
              }}
            />

            <button
              type="button"
              className="btn btn-sm btn-ghost"
              style={{ height: 28, fontSize: 11, padding: '0 6px' }}
              onClick={() => handleAddColumn(0)}
              title="إضافة عمود لليمين"
            >
              + عمود لليمين
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              style={{ height: 28, fontSize: 11, padding: '0 6px' }}
              onClick={() => handleAddColumn(1)}
              title="إضافة عمود لليسار"
            >
              + عمود لليسار
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              style={{ height: 28, fontSize: 11, padding: '0 6px' }}
              onClick={handleDeleteColumn}
              title="حذف العمود المحدد"
            >
              - حذف عمود
            </button>

            <div
              style={{
                width: 1,
                height: 16,
                backgroundColor: 'var(--border)',
                margin: '0 4px',
              }}
            />

            <span className="tiny muted">دوال سريعة:</span>
            {['SUM', 'AVERAGE', 'COUNT', 'MIN', 'MAX'].map((fn) => (
              <button
                key={fn}
                type="button"
                className="btn btn-sm btn-ghost"
                style={{
                  height: 28,
                  fontSize: 11,
                  padding: '0 8px',
                  fontWeight: 600,
                }}
                onClick={() => handleInsertQuickFormula(fn)}
                title={`إدراج دالة =${fn}()`}
              >
                {fn}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 3. شريط الصيغة (Formula Bar - صلب وغير شفاف) */}
      <div
        className="no-print"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '6px 14px',
          borderBottom: '1px solid var(--border)',
          backgroundColor: 'var(--surface, #ffffff)',
          color: 'var(--text)',
          zIndex: 8,
        }}
      >
        <div
          style={{
            minWidth: 50,
            padding: '3px 8px',
            backgroundColor: 'var(--surface-2, #f8fafc)',
            border: '1px solid var(--border)',
            borderRadius: 6,
            textAlign: 'center',
            fontWeight: 700,
            fontSize: 13,
            color: 'var(--text)',
          }}
        >
          {coordToA1(selectedCoord.r, selectedCoord.c)}
        </div>

        <span style={{ fontWeight: 800, color: 'var(--primary)', fontSize: 14 }}>
          fx
        </span>

        <input
          id="formula-bar-input"
          type="text"
          disabled={readOnly}
          value={formulaInputValue}
          onChange={(e) => {
            setFormulaInputValue(e.target.value);
            setCellEditValue(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commitCellValue(formulaInputValue);
            }
          }}
          onBlur={() => {
            commitCellValue(formulaInputValue);
          }}
          style={{
            flex: 1,
            height: 32,
            border: '1px solid var(--border)',
            borderRadius: 6,
            padding: '0 10px',
            fontSize: 13,
            outline: 'none',
            fontFamily: 'monospace',
            backgroundColor: 'var(--surface, #ffffff)',
            color: 'var(--text)',
          }}
          placeholder="أدخل نصاً أو قيمة أو صيغة رياضية تبدأ بعلامة = (مثال: =SUM(A1:A5))"
        />
      </div>

      {/* 4. شبكة الجدول التفاعلية (The Spreadsheet Grid - صلبة بنقاء كامل) */}
      <div
        style={{
          flex: 1,
          overflow: 'auto',
          backgroundColor: 'var(--surface, #ffffff)',
          position: 'relative',
        }}
      >
        <table
          style={{
            borderCollapse: 'collapse',
            tableLayout: 'fixed',
            width: 'max-content',
            minWidth: '100%',
            direction: 'rtl',
            fontFamily: 'inherit',
          }}
        >
          {/* رأس الأعمدة (A, B, C...) */}
          <thead>
            <tr>
              <th
                style={{
                  width: 44,
                  minWidth: 44,
                  height: 28,
                  backgroundColor: 'var(--surface-2, #f1f3f5)',
                  border: '1px solid var(--border)',
                  position: 'sticky',
                  top: 0,
                  right: 0,
                  zIndex: 3,
                }}
              />
              {Array.from({ length: currentSheet.colCount }).map((_, c) => {
                const colWidth = currentSheet.colWidths?.[c] || 110;
                return (
                  <th
                    key={c}
                    style={{
                      width: colWidth,
                      minWidth: colWidth,
                      maxWidth: colWidth,
                      height: 28,
                      backgroundColor: 'var(--surface-2, #f1f3f5)',
                      border: '1px solid var(--border)',
                      fontSize: 12,
                      fontWeight: 600,
                      color: 'var(--muted, #495057)',
                      textAlign: 'center',
                      position: 'sticky',
                      top: 0,
                      zIndex: 2,
                      userSelect: 'none',
                    }}
                  >
                    {colIndexToName(c)}
                  </th>
                );
              })}
            </tr>
          </thead>

          {/* صفوف الخلايا */}
          <tbody>
            {Array.from({ length: currentSheet.rowCount }).map((_, r) => (
              <tr key={r}>
                <td
                  style={{
                    width: 44,
                    minWidth: 44,
                    height: 26,
                    backgroundColor: 'var(--surface-2, #f1f3f5)',
                    border: '1px solid var(--border)',
                    fontSize: 11,
                    fontWeight: 600,
                    color: 'var(--muted, #6c757d)',
                    textAlign: 'center',
                    position: 'sticky',
                    right: 0,
                    zIndex: 1,
                    userSelect: 'none',
                  }}
                >
                  {r + 1}
                </td>

                {Array.from({ length: currentSheet.colCount }).map((_, c) => {
                  if (isCellCoveredByMerge(r, c)) {
                    return null;
                  }

                  const span = getCellMergeSpan(r, c);
                  const isSelected = selectedCoord.r === r && selectedCoord.c === c;
                  const key = cellKey(r, c);
                  const cell = currentSheet.cells[key];
                  const displayValue = getCellDisplayValue(cell, currentSheet.cells);

                  let inRange = false;
                  if (selectionRange) {
                    const minR = Math.min(
                      selectionRange.start.r,
                      selectionRange.end.r,
                    );
                    const maxR = Math.max(
                      selectionRange.start.r,
                      selectionRange.end.r,
                    );
                    const minC = Math.min(
                      selectionRange.start.c,
                      selectionRange.end.c,
                    );
                    const maxC = Math.max(
                      selectionRange.start.c,
                      selectionRange.end.c,
                    );
                    inRange = r >= minR && r <= maxR && c >= minC && c <= maxC;
                  }

                  return (
                    <td
                      key={c}
                      rowSpan={span?.rowSpan}
                      colSpan={span?.colSpan}
                      onClick={() => handleCellClick(r, c)}
                      onDoubleClick={() => {
                        if (!readOnly) {
                          setSelectedCoord({ r, c });
                          startCellEdit();
                        }
                      }}
                      onMouseDown={() => {
                        setIsSelecting(true);
                        setSelectionRange({ start: { r, c }, end: { r, c } });
                      }}
                      onMouseEnter={() => {
                        if (isSelecting && selectionRange) {
                          setSelectionRange((prev) =>
                            prev ? { ...prev, end: { r, c } } : null,
                          );
                        }
                      }}
                      onMouseUp={() => {
                        setIsSelecting(false);
                      }}
                      style={{
                        height: 26,
                        border: isSelected
                          ? '2px solid #2563eb'
                          : inRange
                            ? '1px solid #3b82f6'
                            : '1px solid var(--border)',
                        backgroundColor: inRange
                          ? 'rgba(59, 130, 246, 0.22)'
                          : cell?.bgColor || 'var(--surface, #ffffff)',
                        color: cell?.color || 'var(--text)',
                        fontWeight: cell?.bold ? 700 : 400,
                        fontStyle: cell?.italic ? 'italic' : 'normal',
                        textDecoration: `${cell?.underline ? 'underline' : ''} ${cell?.strike ? 'line-through' : ''}`.trim() || undefined,
                        fontSize: cell?.fontSize ? `${cell.fontSize}px` : '13px',
                        fontFamily: cell?.fontFamily || 'inherit',
                        textAlign: cell?.align || 'right',
                        verticalAlign: cell?.valign || 'middle',
                        whiteSpace: cell?.wrap ? 'normal' : 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        padding: '3px 8px',
                        position: 'relative',
                        cursor: 'cell',
                        userSelect: isSelecting ? 'none' : 'text',
                      }}
                    >
                      {isEditingCell && isSelected ? (
                        <input
                          id="cell-inline-input"
                          autoFocus
                          type="text"
                          value={cellEditValue}
                          onChange={(e) => {
                            setCellEditValue(e.target.value);
                            setFormulaInputValue(e.target.value);
                          }}
                          onKeyDown={(e) => {
                            const isZ =
                              e.code === 'KeyZ' ||
                              e.key.toLowerCase() === 'z' ||
                              e.key === 'ئ';
                            const isY =
                              e.code === 'KeyY' ||
                              e.key.toLowerCase() === 'y' ||
                              e.key === 'إ';
                            const isCtrlOrCmd = e.ctrlKey || e.metaKey;

                            if (isCtrlOrCmd && !e.shiftKey && isZ) {
                              e.preventDefault();
                              // تراجع فوري عن الكتابة داخل الخلية
                              setCellEditValue(initialCellEditValue);
                              setFormulaInputValue(initialCellEditValue);
                              setIsEditingCell(false);
                              return;
                            }
                            if (
                              (isCtrlOrCmd && isY) ||
                              (isCtrlOrCmd && e.shiftKey && isZ)
                            ) {
                              e.preventDefault();
                              handleRedo();
                              return;
                            }
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              commitCellValue(cellEditValue);
                              setSelectedCoord((prev) => ({
                                ...prev,
                                r: Math.min(currentSheet.rowCount - 1, prev.r + 1),
                              }));
                            } else if (e.key === 'Tab') {
                              e.preventDefault();
                              commitCellValue(cellEditValue);
                              setSelectedCoord((prev) => ({
                                ...prev,
                                c: Math.min(currentSheet.colCount - 1, prev.c + 1),
                              }));
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              setCellEditValue(initialCellEditValue);
                              setFormulaInputValue(initialCellEditValue);
                              setIsEditingCell(false);
                            }
                          }}
                          onBlur={() => {
                            commitCellValue(cellEditValue);
                          }}
                          style={{
                            width: '100%',
                            height: '100%',
                            border: 'none',
                            outline: 'none',
                            background: 'transparent',
                            fontFamily: 'inherit',
                            fontSize: 'inherit',
                            fontWeight: 'inherit',
                            textAlign: 'inherit',
                            color: 'inherit',
                            padding: 0,
                            margin: 0,
                          }}
                        />
                      ) : (
                        displayValue
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 5. شريط أوراق العمل السفلي (Sheet Tabs Bar) */}
      <div
        className="no-print"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '6px 12px',
          borderTop: '1px solid var(--border)',
          backgroundColor: 'var(--surface-2, #f8fafc)',
          color: 'var(--text)',
          overflowX: 'auto',
          zIndex: 7,
        }}
      >
        {!readOnly && (
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            style={{ minWidth: 30, height: 30, padding: 0 }}
            onClick={handleAddSheet}
            title="إضافة ورقة عمل جديدة"
          >
            <Icon name="plus" size={16} />
          </button>
        )}

        {doc.sheets.map((sh, idx) => {
          const isActive = idx === activeSheetIdx;
          return (
            <div
              key={sh.id || idx}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                backgroundColor: isActive
                  ? '#107c41'
                  : 'var(--surface, #ffffff)',
                color: isActive ? '#ffffff' : 'var(--text)',
                border: '1px solid var(--border)',
                borderRadius: 8,
                padding: '4px 12px',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
              onClick={() => setActiveSheetIdx(idx)}
            >
              <span>{sh.name}</span>
              {!readOnly && (
                <div style={{ display: 'inline-flex', gap: 2, marginRight: 4 }}>
                  <button
                    type="button"
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: isActive ? '#fff' : 'inherit',
                      cursor: 'pointer',
                      padding: 1,
                      display: 'flex',
                      alignItems: 'center',
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setRenameSheetModal({
                        open: true,
                        sheetIdx: idx,
                        name: sh.name,
                      });
                    }}
                    title="إعادة تسمية الورقة"
                  >
                    <Icon name="edit" size={12} />
                  </button>
                  {doc.sheets.length > 1 && (
                    <button
                      type="button"
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: isActive ? '#fff' : 'inherit',
                        cursor: 'pointer',
                        padding: 1,
                        display: 'flex',
                        alignItems: 'center',
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteSheet(idx);
                      }}
                      title="حذف هذه الورقة"
                    >
                      <Icon name="close" size={12} />
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* نافذة إعادة تسمية الورقة */}
      {renameSheetModal.open && (
        <Modal
          open={renameSheetModal.open}
          onClose={() =>
            setRenameSheetModal({ open: false, sheetIdx: 0, name: '' })
          }
          title="إعادة تسمية ورقة العمل"
        >
          <div className="col" style={{ gap: 14 }}>
            <TextInput
              autoFocus
              value={renameSheetModal.name}
              onChange={(e) =>
                setRenameSheetModal((prev) => ({
                  ...prev,
                  name: e.target.value,
                }))
              }
              placeholder="اسم ورقة العمل الجديد..."
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button
                variant="ghost"
                onClick={() =>
                  setRenameSheetModal({ open: false, sheetIdx: 0, name: '' })
                }
              >
                إلغاء
              </Button>
              <Button variant="primary" onClick={handleConfirmRenameSheet}>
                تأكيد
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
