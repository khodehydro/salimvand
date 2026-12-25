import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Icon } from '@salimvand/ui';
import { formatRial, toAsciiDigits } from '@salimvand/shared';
import { api } from '../lib/api';
import { paramsFromHash } from '../lib/admin-route';
import { PwIcon } from '../components/products-ui';
import './new-pages-workspace.css';

type StocktakeTab = 'stocktake' | 'fast-purchase';

type SessionRow = {
  id: string;
  title: string;
  scopeType: string;
  scopeLabel: string | null;
  status: string;
  startedAt: string;
  completedAt: string | null;
  summary: { totalItems: number; countedItems: number; discrepancyItems: number };
};

type SessionDetail = {
  session: {
    id: string;
    title: string;
    scopeType: string;
    scopeLabel: string | null;
    status: string;
    startedAt: string;
    completedAt: string | null;
  };
  summary: {
    totalLines: number;
    countedLines: number;
    matchedItemsCount: number;
    missingItemsCount: number;
    extraItemsCount: number;
    discrepancyCount: number;
    totalVarianceUnits: number;
    totalVarianceCostRial: string;
  };
  lines: Array<{
    id: string;
    inventoryItemId: string;
    expectedQty: number;
    countedQty: number;
    variance: number;
    counted: boolean;
    notes: string | null;
    varianceCostRial: string;
    purchasePrice: string;
    salePrice: string;
    barcode: string | null;
    productName: string;
    productCode: string;
    partNumber: string | null;
    brandName: string | null;
    location: { id: string; code: string; name: string } | null;
    basket: { id: string; code: string; name: string } | null;
  }>;
  androidSyncContract: {
    operationsEndpoint: string;
    batchEndpoint: string;
    supportedOperations: string[];
    idempotencyHeader: string;
  };
};

type FilterLocation = { id: string; code: string; name: string; type?: string; parentId?: string | null };
type SupplierOption = { id: string; name: string };

type FastPurchaseLine = {
  key: string;
  inventoryItemId?: string | null;
  barcode: string;
  productName: string;
  brandName?: string;
  currentQty: number;
  currentPurchasePrice: number;
  quantity: number;
  unitPrice: number;
  currentSalePrice: number;
  suggestedSalePrice: number;
  matched: boolean;
};

function computeWac(oldQty: number, oldCost: number, addedQty: number, newCost: number): number {
  const totalQty = Math.max(0, oldQty) + Math.max(0, addedQty);
  if (totalQty <= 0) return Math.max(0, newCost);
  return Math.round((Math.max(0, oldQty) * Math.max(0, oldCost) + Math.max(0, addedQty) * Math.max(0, newCost)) / totalQty);
}

export function StocktakePage({ canManagePurchase }: { canManagePurchase: boolean }) {
  const initialParams = typeof window !== 'undefined' ? paramsFromHash(window.location.hash) : {};
  const [tab, setTab] = useState<StocktakeTab>(
    initialParams.tab === 'purchase' && canManagePurchase ? 'fast-purchase' : 'stocktake',
  );
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // Shared camera barcode scanner state (works on mobile Android Chrome with BarcodeDetector)
  const [cameraTarget, setCameraTarget] = useState<'stocktake' | 'purchase' | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanLoopRef = useRef<number | null>(null);

  // --- Stocktake state ---
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [activeSession, setActiveSession] = useState<SessionDetail | null>(null);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [locations, setLocations] = useState<FilterLocation[]>([]);
  const [scopeType, setScopeType] = useState<'scan' | 'shelf' | 'basket' | 'all'>('scan');
  const [scopeId, setScopeId] = useState('');
  const [sessionTitle, setSessionTitle] = useState('');
  const [scanCode, setScanCode] = useState('');
  const [scanning, setScanning] = useState(false);
  const [lastScanMsg, setLastScanMsg] = useState('');
  const [commitBusy, setCommitBusy] = useState(false);
  const [showDiscrepanciesOnly, setShowDiscrepanciesOnly] = useState(false);
  const barcodeInputRef = useRef<HTMLInputElement | null>(null);

  // --- Fast Purchase + WAC state ---
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [supplierId, setSupplierId] = useState('');
  const [purchaseBarcode, setPurchaseBarcode] = useState('');
  const [purchaseLines, setPurchaseLines] = useState<FastPurchaseLine[]>([]);
  const [markupPercent, setMarkupPercent] = useState(30);
  const [pricingMode, setPricingMode] = useState<'wac' | 'latest'>('wac');
  const [autoUpdateSalePrice, setAutoUpdateSalePrice] = useState(true);
  const [createMissing, setCreateMissing] = useState(true);
  const [paidAmount, setPaidAmount] = useState('0');
  const [excelBusy, setExcelBusy] = useState(false);
  const [purchaseSaving, setPurchaseSaving] = useState(false);
  const [excelSummary, setExcelSummary] = useState<{ fileName: string; matchedCount: number; unmatchedCount: number } | null>(null);
  const purchaseBarcodeRef = useRef<HTMLInputElement | null>(null);

  const stopCamera = useCallback(() => {
    if (scanLoopRef.current) {
      window.clearInterval(scanLoopRef.current);
      scanLoopRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraTarget(null);
  }, []);

  useEffect(() => stopCamera, [stopCamera]);

  const loadInitial = useCallback(async () => {
    setLoadingSessions(true);
    try {
      const [sessRes, filtersRes, supRes] = await Promise.all([
        api<{ data: SessionRow[] }>('/stocktake/sessions'),
        api<{ data: { locations?: FilterLocation[]; shelves?: FilterLocation[] } }>('/public/filters'),
        api<{ data: SupplierOption[] }>('/suppliers'),
      ]);
      setSessions(sessRes.data ?? []);
      const rawLocs = filtersRes.data?.locations ?? filtersRes.data?.shelves ?? [];
      setLocations(rawLocs);
      const supList = supRes.data ?? [];
      setSuppliers(supList);
      if (supList.length > 0 && !supplierId) setSupplierId(supList[0].id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoadingSessions(false);
    }
  }, [supplierId]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  const openSession = async (id: string) => {
    setError('');
    try {
      const res = await api<{ data: SessionDetail }>(`/stocktake/sessions/${id}`);
      setActiveSession(res.data);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleCreateSession = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await api<{ data: SessionDetail }>('/stocktake/sessions', {
        method: 'POST',
        body: JSON.stringify({
          title: sessionTitle.trim() || undefined,
          scopeType,
          scopeId: scopeType === 'shelf' || scopeType === 'basket' ? scopeId || undefined : undefined,
        }),
      });
      setActiveSession(res.data);
      setSessionTitle('');
      setNotice('جلسه انبارگردانی ایجاد شد. با دوربین موبایل یا بارکدخوان اسکن کنید.');
      void loadInitial();
      setTimeout(() => barcodeInputRef.current?.focus(), 50);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleScanStocktake = async (codeValue?: string) => {
    if (!activeSession) return;
    const code = toAsciiDigits(codeValue ?? scanCode).trim();
    if (!code) return;
    setError('');
    setLastScanMsg('');
    setScanning(true);
    try {
      const res = await api<{
        data: {
          matchType?: string;
          addedCount?: number;
          line?: { productName: string; countedQty: number; expectedQty: number };
          item?: { productName: string };
          items?: Array<{ productName: string; expectedQty: number }>;
        };
      }>(`/stocktake/sessions/${activeSession.session.id}/scan`, {
        method: 'POST',
        body: JSON.stringify({ barcode: code, incrementBy: 1, addLocationItems: true }),
      });
      if (res.data.line) {
        setLastScanMsg(
          `ثبت شمارش: ${res.data.line.productName} → شمارش واقعی ${res.data.line.countedQty} (سیستم: ${res.data.line.expectedQty})`,
        );
      } else if (res.data.matchType === 'location' || res.data.matchType === 'basket') {
        setLastScanMsg(`قفسه/سبد شناسایی شد و ${(res.data.addedCount ?? 0).toLocaleString('fa-IR')} قلم به لیست شمارش اضافه شد.`);
      } else {
        setLastScanMsg('موردی با این بارکد پیدا نشد.');
      }
      setScanCode('');
      await openSession(activeSession.session.id);
      setTimeout(() => barcodeInputRef.current?.focus(), 30);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setScanning(false);
    }
  };

  const handleSetLineCount = async (inventoryItemId: string, countedQty: number) => {
    if (!activeSession) return;
    const qty = Math.max(0, Math.floor(countedQty));
    try {
      await api(`/stocktake/sessions/${activeSession.session.id}/count`, {
        method: 'PATCH',
        body: JSON.stringify({ inventoryItemId, countedQty: qty }),
      });
      await openSession(activeSession.session.id);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleCommitSession = async () => {
    if (!activeSession) return;
    setError('');
    setNotice('');
    setCommitBusy(true);
    try {
      const res = await api<{ data: { adjustedItems: number; totalVarianceUnits: number } }>(
        `/stocktake/sessions/${activeSession.session.id}/commit`,
        {
          method: 'POST',
          body: JSON.stringify({ applyAdjustment: true, onlyCounted: true }),
        },
      );
      setNotice(
        `انبارگردانی نهایی شد و موجودی ${res.data.adjustedItems.toLocaleString('fa-IR')} قلم به‌طور خودکار اصلاح گردید.`,
      );
      await openSession(activeSession.session.id);
      void loadInitial();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCommitBusy(false);
    }
  };

  const handlePurchaseBarcodeScan = async (codeValue?: string) => {
    const code = toAsciiDigits(codeValue ?? purchaseBarcode).trim();
    if (!code) return;
    setError('');
    try {
      const res = await api<{
        data: {
          found: boolean;
          barcode: string;
          item?: {
            id: string;
            barcode: string;
            productName: string;
            brandName: string | null;
            currentQty: number;
            currentPurchasePrice: string;
            currentSalePrice: string;
            suggestedSalePrice: string;
          };
        };
      }>(`/purchases/scan-barcode?barcode=${encodeURIComponent(code)}&markupPercent=${markupPercent}`);
      if (res.data.found && res.data.item) {
        const found = res.data.item;
        const existingIdx = purchaseLines.findIndex((l) => l.inventoryItemId === found.id);
        if (existingIdx >= 0) {
          setPurchaseLines((prev) =>
            prev.map((row, i) => (i === existingIdx ? { ...row, quantity: row.quantity + 1 } : row)),
          );
        } else {
          const curPurchase = Number(found.currentPurchasePrice) || 0;
          setPurchaseLines((prev) => [
            ...prev,
            {
              key: `${found.id}-${Date.now()}`,
              inventoryItemId: found.id,
              barcode: found.barcode,
              productName: found.productName,
              brandName: found.brandName ?? '',
              currentQty: found.currentQty,
              currentPurchasePrice: curPurchase,
              quantity: 1,
              unitPrice: curPurchase,
              currentSalePrice: Number(found.currentSalePrice) || 0,
              suggestedSalePrice: Number(found.suggestedSalePrice) || 0,
              matched: true,
            },
          ]);
        }
      } else {
        setPurchaseLines((prev) => [
          ...prev,
          {
            key: `new-${Date.now()}`,
            inventoryItemId: null,
            barcode: code,
            productName: `کالای بارکد ${code}`,
            brandName: '',
            currentQty: 0,
            currentPurchasePrice: 0,
            quantity: 1,
            unitPrice: 0,
            currentSalePrice: 0,
            suggestedSalePrice: 0,
            matched: false,
          },
        ]);
        setNotice(`بارکد ${code} در انبار نبود؛ به‌عنوان ردیف جدید اضافه شد.`);
      }
      setPurchaseBarcode('');
      setTimeout(() => purchaseBarcodeRef.current?.focus(), 30);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleSupplierExcelUpload = async (file: File) => {
    setError('');
    setNotice('');
    setExcelBusy(true);
    try {
      const isCsv = file.name.toLowerCase().endsWith('.csv') || file.type.includes('csv');
      let payload: Record<string, unknown>;
      if (isCsv) {
        const csvText = await file.text();
        payload = { csvText, fileName: file.name, supplierId, markupPercent };
      } else {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result ?? ''));
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        payload = { fileBase64: dataUrl, fileName: file.name, supplierId, markupPercent };
      }
      const res = await api<{
        data: {
          fileName: string;
          matchedCount: number;
          unmatchedCount: number;
          rows: Array<{
            inventoryItemId: string | null;
            barcode: string;
            productName: string;
            brandName: string;
            currentQty: number;
            incomingQty: number;
            currentPurchasePrice: number;
            incomingUnitPrice: number;
            currentSalePrice: number;
            suggestedSalePrice: number;
            matched: boolean;
          }>;
        };
      }>('/purchases/excel-preview', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setExcelSummary({
        fileName: res.data.fileName,
        matchedCount: res.data.matchedCount,
        unmatchedCount: res.data.unmatchedCount,
      });
      const imported: FastPurchaseLine[] = res.data.rows.map((r, idx) => ({
        key: `xl-${idx}-${Date.now()}`,
        inventoryItemId: r.inventoryItemId,
        barcode: r.barcode,
        productName: r.productName,
        brandName: r.brandName,
        currentQty: r.currentQty,
        currentPurchasePrice: r.currentPurchasePrice,
        quantity: r.incomingQty,
        unitPrice: r.incomingUnitPrice,
        currentSalePrice: r.currentSalePrice,
        suggestedSalePrice: r.suggestedSalePrice,
        matched: r.matched,
      }));
      setPurchaseLines((prev) => [...prev, ...imported]);
      setNotice(`فایل «${res.data.fileName}» خوانده شد: ${res.data.matchedCount} قلم با انبار تطبیق داده شد.`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setExcelBusy(false);
    }
  };

  const handleCommitFastPurchase = async (event: FormEvent) => {
    event.preventDefault();
    if (!supplierId) {
      setError('تأمین‌کننده را انتخاب کنید.');
      return;
    }
    if (!purchaseLines.length) {
      setError('حداقل یک قلم خرید با بارکد یا اکسل اضافه کنید.');
      return;
    }
    setError('');
    setNotice('');
    setPurchaseSaving(true);
    try {
      const res = await api<{
        data: { number: string; total: string; pricingUpdates?: Array<{ productName: string; newPurchasePrice: string; newQuantity: number }> };
      }>('/purchases/fast-create', {
        method: 'POST',
        body: JSON.stringify({
          supplierId,
          paidAmount: Number(toAsciiDigits(paidAmount).replace(/\D/g, '')) || 0,
          pricingMode,
          autoUpdateSalePrice,
          markupPercent,
          createMissing,
          lines: purchaseLines.map((l) => ({
            inventoryItemId: l.inventoryItemId || undefined,
            barcode: l.barcode || undefined,
            productName: l.productName,
            brandName: l.brandName || undefined,
            quantity: l.quantity,
            unitPrice: String(l.unitPrice),
            newSalePrice: autoUpdateSalePrice ? String(l.suggestedSalePrice) : undefined,
          })),
        }),
      });
      setNotice(
        `فاکتور خرید ${res.data.number} به مبلغ ${formatRial(res.data.total)} ثبت شد، موجودی انبار افزایش یافت و قیمت خرید میانگین موزون به‌روزرسانی شد.`,
      );
      setPurchaseLines([]);
      setExcelSummary(null);
      setPaidAmount('0');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPurchaseSaving(false);
    }
  };

  const startMobileCamera = async (target: 'stocktake' | 'purchase') => {
    setError('');
    const Detector = (window as unknown as { BarcodeDetector?: new (opts?: { formats: string[] }) => { detect: (src: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>> } }).BarcodeDetector;
    if (!Detector || !navigator.mediaDevices?.getUserMedia) {
      setError('اسکن با دوربین زنده در این مرورگر پشتیبانی نمی‌شود؛ بارکد را با بارکدخوان یا کادر متنی وارد کنید.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
      });
      streamRef.current = stream;
      setCameraTarget(target);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      }, 60);
      const detector = new Detector({ formats: ['ean_13', 'ean_8', 'code_128', 'code_39', 'qr_code'] });
      let lastVal = '';
      let lastTime = 0;
      scanLoopRef.current = window.setInterval(async () => {
        if (!videoRef.current) return;
        try {
          const codes = await detector.detect(videoRef.current);
          const val = codes[0]?.rawValue?.trim();
          if (val && (val !== lastVal || Date.now() - lastTime > 1800)) {
            lastVal = val;
            lastTime = Date.now();
            stopCamera();
            if (target === 'stocktake') void handleScanStocktake(val);
            else void handlePurchaseBarcodeScan(val);
          }
        } catch {
          // ignore frame error
        }
      }, 280);
    } catch {
      setError('دسترسی به دوربین داده نشد یا دوربین در دستگاه موجود نیست.');
    }
  };

  const purchaseTotalRial = purchaseLines.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0);
  const shelfLocations = locations.filter((l) => l.type !== 'basket');
  const basketLocations = locations.filter((l) => l.type === 'basket');

  return (
    <div className="cashbox-workspace np-page page-stack">
      <section className="panel">
        <div className="panel-header">
          <div>
            <span className="eyebrow">مدیریت هوشمند انبار و خرید</span>
            <h2>انبارگردانی با بارکد موبایل و ثبت سریع خرید (میانگین موزون)</h2>
            <p className="muted">
              اسکن دوربین موبایل یا بارکدخوان برای شمارش سریع قفسه/سبد، گزارش مغایرت و اصلاح خودکار موجودی + ثبت سریع خرید با اکسل/بارکد
            </p>
          </div>
          <div className="row-actions" style={{ flexWrap: 'wrap' }}>
            <button
              type="button"
              className={tab === 'stocktake' ? 'primary' : 'outline'}
              onClick={() => { setTab('stocktake'); stopCamera(); setNotice(''); setError(''); }}
            >
              <PwIcon name="barcode" size={15} /> انبارگردانی با بارکد موبایل
            </button>
            {canManagePurchase && (
              <button
                type="button"
                className={tab === 'fast-purchase' ? 'primary' : 'outline'}
                onClick={() => { setTab('fast-purchase'); stopCamera(); setNotice(''); setError(''); }}
              >
                <Icon name="upload" size={15} /> ثبت سریع خرید (بارکد و اکسل + WAC)
              </button>
            )}
          </div>
        </div>
        {notice && <div className="notice success">{notice}</div>}
        {error && <div className="notice danger">{error}</div>}
      </section>

      {cameraTarget && (
        <section className="panel" style={{ borderColor: '#ea580c' }}>
          <div className="panel-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Icon name="camera" size={18} />
              <strong>دوربین اسکن بارکد فعال است ({cameraTarget === 'stocktake' ? 'انبارگردانی' : 'ثبت خرید'})</strong>
            </div>
            <button type="button" className="outline" onClick={stopCamera}>
              <Icon name="x" size={14} /> بستن دوربین
            </button>
          </div>
          <div style={{ maxWidth: 420, margin: '0 auto', borderRadius: 12, overflow: 'hidden', background: '#000' }}>
            <video ref={videoRef} playsInline muted style={{ width: '100%', display: 'block' }} />
          </div>
        </section>
      )}

      {/* TAB 1: MOBILE BARCODE STOCKTAKE */}
      {tab === 'stocktake' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.6fr) minmax(0, 1fr)', gap: 16 }}>
          <div className="page-stack">
            {!activeSession ? (
              <section className="panel">
                <div className="panel-header">
                  <div>
                    <h3>شروع جلسه انبارگردانی جدید</h3>
                    <p className="muted">حالت اسکن قفسه، سبد، کل انبار یا اسکن آزاد با دوربین موبایل</p>
                  </div>
                </div>
                <form onSubmit={handleCreateSession} className="form-grid">
                  <label>
                    محدوده انبارگردانی
                    <select
                      value={scopeType}
                      onChange={(e) => { setScopeType(e.target.value as typeof scopeType); setScopeId(''); }}
                    >
                      <option value="scan">اسکن آزاد با بارکد موبایل / بارکدخوان</option>
                      <option value="shelf">بر اساس قفسه مشخص</option>
                      <option value="basket">بر اساس سبد مشخص</option>
                      <option value="all">کل اقلام فعال انبار</option>
                    </select>
                  </label>

                  {scopeType === 'shelf' && (
                    <label>
                      انتخاب قفسه
                      <select required value={scopeId} onChange={(e) => setScopeId(e.target.value)}>
                        <option value="">انتخاب قفسه</option>
                        {shelfLocations.map((l) => (
                          <option key={l.id} value={l.id}>{l.name} ({l.code})</option>
                        ))}
                      </select>
                    </label>
                  )}

                  {scopeType === 'basket' && (
                    <label>
                      انتخاب سبد
                      <select required value={scopeId} onChange={(e) => setScopeId(e.target.value)}>
                        <option value="">انتخاب سبد</option>
                        {basketLocations.map((l) => (
                          <option key={l.id} value={l.id}>{l.name} ({l.code})</option>
                        ))}
                      </select>
                    </label>
                  )}

                  <label className={scopeType === 'scan' || scopeType === 'all' ? 'span-2' : ''}>
                    عنوان جلسه (اختیاری)
                    <input
                      value={sessionTitle}
                      onChange={(e) => setSessionTitle(e.target.value)}
                      placeholder="مثلاً انبارگردانی پایان هفته قفسه A"
                    />
                  </label>

                  <div className="span-2">
                    <button type="submit" className="primary">
                      <Icon name="plus" size={15} /> ایجاد و شروع شمارش
                    </button>
                  </div>
                </form>
              </section>
            ) : (
              <>
                <section className="panel">
                  <div className="panel-header">
                    <div>
                      <h3>{activeSession.session.title}</h3>
                      <p className="muted">
                        {activeSession.session.scopeLabel} · وضعیت:{' '}
                        <strong>
                          {activeSession.session.status === 'open' ? 'در حال شمارش' : activeSession.session.status === 'completed' ? 'تکمیل و اصلاح شد' : 'لغو شده'}
                        </strong>
                      </p>
                    </div>
                    <div className="row-actions">
                      <button type="button" className="outline" onClick={() => setActiveSession(null)}>
                        جلسات دیگر
                      </button>
                    </div>
                  </div>

                  {activeSession.session.status === 'open' && (
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                      <input
                        ref={barcodeInputRef}
                        value={scanCode}
                        onChange={(e) => setScanCode(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleScanStocktake();
                          }
                        }}
                        placeholder="بارکد کالا یا کد قفسه/سبد را اسکن یا تایپ کنید (Enter)..."
                        style={{ flex: 1, minWidth: 220 }}
                      />
                      <button type="button" className="primary" disabled={scanning} onClick={() => void handleScanStocktake()}>
                        <PwIcon name="barcode" size={16} /> اسکن (+۱ شمارش)
                      </button>
                      <button type="button" className="outline" onClick={() => void startMobileCamera('stocktake')}>
                        <Icon name="camera" size={16} /> دوربین موبایل
                      </button>
                    </div>
                  )}

                  {lastScanMsg && <div className="notice success">{lastScanMsg}</div>}

                  <div className="kpi-grid" style={{ marginTop: 10 }}>
                    <div className="kpi-card">
                      <small>اقلام شمارش‌شده</small>
                      <strong>{activeSession.summary.countedLines.toLocaleString('fa-IR')} از {activeSession.summary.totalLines.toLocaleString('fa-IR')}</strong>
                    </div>
                    <div className="kpi-card">
                      <small>اقلام دارای مغایرت</small>
                      <strong>{activeSession.summary.discrepancyCount.toLocaleString('fa-IR')} قلم</strong>
                      <span>{activeSession.summary.missingItemsCount} کسری · {activeSession.summary.extraItemsCount} اضافی</span>
                    </div>
                    <div className="kpi-card">
                      <small>اختلاف ریالی به قیمت خرید</small>
                      <strong>{formatRial(activeSession.summary.totalVarianceCostRial)}</strong>
                      <span>مجموع تغییر تعداد: {activeSession.summary.totalVarianceUnits.toLocaleString('fa-IR')}</span>
                    </div>
                  </div>
                </section>

                <section className="panel">
                  <div className="panel-header">
                    <div>
                      <h3>لیست شمارش و گزارش مغایرت</h3>
                    </div>
                    <div className="row-actions">
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
                        <input
                          type="checkbox"
                          checked={showDiscrepanciesOnly}
                          onChange={(e) => setShowDiscrepanciesOnly(e.target.checked)}
                        />
                        فقط اقلام دارای مغایرت
                      </label>
                      {activeSession.session.status === 'open' && (
                        <button type="button" className="primary" disabled={commitBusy} onClick={() => void handleCommitSession()}>
                          <Icon name="check-circle" size={16} /> {commitBusy ? 'در حال اصلاح...' : 'اصلاح خودکار موجودی و بستن'}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>محصول و بارکد</th>
                          <th>قفسه / سبد</th>
                          <th>موجودی سیستم</th>
                          <th>شمارش واقعی</th>
                          <th>مغایرت</th>
                          <th>عملیات سریع</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeSession.lines
                          .filter((l) => !showDiscrepanciesOnly || l.variance !== 0)
                          .map((line) => (
                            <tr key={line.id}>
                              <td>
                                <strong>{line.productName}</strong>
                                <small className="muted" style={{ display: 'block' }}>
                                  {line.productCode} · <span dir="ltr">{line.barcode}</span>
                                  {line.brandName ? ` · ${line.brandName}` : ''}
                                </small>
                              </td>
                              <td>
                                {line.location ? `${line.location.name} (${line.location.code})` : 'بدون قفسه'}
                                {line.basket ? ` / سبد ${line.basket.code}` : ''}
                              </td>
                              <td>{line.expectedQty.toLocaleString('fa-IR')}</td>
                              <td>
                                {activeSession.session.status === 'open' ? (
                                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                    <button
                                      type="button"
                                      className="outline"
                                      style={{ padding: '2px 8px' }}
                                      onClick={() => void handleSetLineCount(line.inventoryItemId, line.countedQty - 1)}
                                    >
                                      <Icon name="minus" size={13} />
                                    </button>
                                    <input
                                      type="number"
                                      min={0}
                                      value={line.countedQty}
                                      onChange={(e) => void handleSetLineCount(line.inventoryItemId, Number(e.target.value) || 0)}
                                      style={{ width: 68, textAlign: 'center' }}
                                    />
                                    <button
                                      type="button"
                                      className="outline"
                                      style={{ padding: '2px 8px' }}
                                      onClick={() => void handleSetLineCount(line.inventoryItemId, line.countedQty + 1)}
                                    >
                                      <Icon name="plus" size={13} />
                                    </button>
                                  </div>
                                ) : (
                                  <strong>{line.countedQty.toLocaleString('fa-IR')}</strong>
                                )}
                              </td>
                              <td>
                                <span
                                  className="badge"
                                  style={{
                                    color: line.variance === 0 ? '#15803d' : line.variance < 0 ? '#b91c1c' : '#b45309',
                                  }}
                                >
                                  {line.variance > 0 ? `+${line.variance.toLocaleString('fa-IR')}` : line.variance.toLocaleString('fa-IR')}
                                </span>
                              </td>
                              <td>
                                {activeSession.session.status === 'open' && (
                                  <button
                                    type="button"
                                    className="row-action"
                                    onClick={() => void handleSetLineCount(line.inventoryItemId, line.expectedQty)}
                                  >
                                    تایید برابر سیستم
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                        {activeSession.lines.length === 0 && (
                          <tr><td colSpan={6} className="muted">هنوز قلمی اسکن نشده است. بارکد کالا یا قفسه را وارد کنید.</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>
              </>
            )}
          </div>

          <section className="panel">
            <div className="panel-header">
              <div>
                <h3>جلسات انبارگردانی اخیر</h3>
                <p className="muted">سوابق انبارگردانی و وضعیت اصلاح موجودی</p>
              </div>
              <button type="button" className="outline" onClick={() => void loadInitial()}>
                <Icon name="refresh-cw" size={14} />
              </button>
            </div>
            {loadingSessions && <p className="muted">در حال بارگذاری...</p>}
            <div style={{ display: 'grid', gap: 8 }}>
              {sessions.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => void openSession(s.id)}
                  style={{
                    textAlign: 'right',
                    padding: 12,
                    borderRadius: 10,
                    border: `1px solid ${activeSession?.session.id === s.id ? '#ea580c' : 'var(--border, #e2e8f0)'}`,
                    background: 'var(--surface, #ffffff)',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <strong>{s.title}</strong>
                    <span className="badge">{s.status === 'open' ? 'باز' : s.status === 'completed' ? 'تکمیل' : 'لغو'}</span>
                  </div>
                  <small className="muted" style={{ display: 'block', marginTop: 4 }}>
                    {s.summary.totalItems.toLocaleString('fa-IR')} قلم · {s.summary.discrepancyItems.toLocaleString('fa-IR')} مغایرت
                  </small>
                </button>
              ))}
              {sessions.length === 0 && !loadingSessions && <p className="muted">هنوز جلسه‌ای ثبت نشده است.</p>}
            </div>
            <div style={{ marginTop: 14, padding: 10, borderRadius: 10, background: 'var(--bg, #f8fafc)', border: '1px solid var(--border, #e2e8f0)', fontSize: 12 }}>
              <strong style={{ display: 'block', marginBottom: 4 }}>ساختار API آماده اپلیکیشن اندروید:</strong>
              <code dir="ltr">/api/v1/stocktake/android/manifest</code> · <code dir="ltr">/api/v1/sync/operations</code> (<code>stocktake.count</code>, <code>stocktake.commit</code>)
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: FAST PURCHASE BY BARCODE / SUPPLIER EXCEL + WAC */}
      {tab === 'fast-purchase' && canManagePurchase && (
        <div className="page-stack">
          <section className="panel">
            <div className="panel-header">
              <div>
                <h3>ثبت سریع فاکتور خرید با بارکد یا اکسل تأمین‌کننده</h3>
                <p className="muted">
                  افزایش خودکار موجودی انبار + محاسبه میانگین موزون قیمت خرید (WAC) + پیشنهاد قیمت فروش هوشمند
                </p>
              </div>
            </div>

            <div className="form-grid" style={{ marginBottom: 14 }}>
              <label>
                تأمین‌کننده
                <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} required>
                  <option value="">انتخاب تأمین‌کننده</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </label>

              <label>
                روش محاسبه قیمت خرید پس از ورود کالا
                <select value={pricingMode} onChange={(e) => setPricingMode(e.target.value as 'wac' | 'latest')}>
                  <option value="wac">میانگین موزون قیمت خرید (Weighted Average Cost)</option>
                  <option value="latest">جایگزینی با آخرین قیمت خرید</option>
                </select>
              </label>

              <label>
                درصد سود پیشنهادی قیمت فروش (%)
                <input
                  type="number"
                  min={0}
                  max={300}
                  value={markupPercent}
                  onChange={(e) => setMarkupPercent(Math.max(0, Number(e.target.value) || 0))}
                />
              </label>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, justifyContent: 'center' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={autoUpdateSalePrice}
                    onChange={(e) => setAutoUpdateSalePrice(e.target.checked)}
                  />
                  <span>به‌روزرسانی خودکار قیمت فروش بر اساس حاشیه سود</span>
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={createMissing}
                    onChange={(e) => setCreateMissing(e.target.checked)}
                  />
                  <span>ایجاد خودکار کالاهای جدید یافت‌نشده در انبار</span>
                </label>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.3fr) minmax(0, 1fr)', gap: 12 }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input
                  ref={purchaseBarcodeRef}
                  value={purchaseBarcode}
                  onChange={(e) => setPurchaseBarcode(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handlePurchaseBarcodeScan();
                    }
                  }}
                  placeholder="اسکن بارکد کالا برای افزودن به فاکتور خرید..."
                  style={{ flex: 1, minWidth: 200 }}
                />
                <button type="button" className="primary" onClick={() => void handlePurchaseBarcodeScan()}>
                  <PwIcon name="barcode" size={15} /> افزودن با بارکد
                </button>
                <button type="button" className="outline" onClick={() => void startMobileCamera('purchase')}>
                  <Icon name="camera" size={15} /> دوربین
                </button>
              </div>

              <label
                className="outline"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  cursor: 'pointer',
                  padding: '9px 14px',
                  borderRadius: 10,
                }}
              >
                <Icon name="upload" size={16} />
                <span>{excelBusy ? 'در حال خواندن اکسل...' : 'ورود اکسل / CSV تأمین‌کننده'}</span>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleSupplierExcelUpload(file);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>

            {excelSummary && (
              <p className="muted" style={{ marginTop: 10 }}>
                فایل «{excelSummary.fileName}»: {excelSummary.matchedCount.toLocaleString('fa-IR')} تطبیق‌یافته با انبار، {excelSummary.unmatchedCount.toLocaleString('fa-IR')} ردیف جدید
              </p>
            )}
          </section>

          <form onSubmit={handleCommitFastPurchase} className="panel">
            <div className="panel-header">
              <div>
                <h3>اقلام فاکتور خرید و محاسبه میانگین موزون (WAC)</h3>
                <p className="muted">پیش‌نمایش زنده قیمت خرید میانگین موزون و قیمت فروش پیشنهادی پیش از ثبت</p>
              </div>
              {purchaseLines.length > 0 && (
                <span className="badge">جمع فاکتور: {formatRial(purchaseTotalRial)}</span>
              )}
            </div>

            <div className="table-wrap" style={{ marginBottom: 14 }}>
              <table>
                <thead>
                  <tr>
                    <th>کالا / بارکد</th>
                    <th>موجودی فعلی</th>
                    <th>تعداد خرید</th>
                    <th>قیمت خرید واحد (ریال)</th>
                    <th>میانگین موزون جدید</th>
                    <th>قیمت فروش پیشنهادی</th>
                    <th>جمع کل</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {purchaseLines.map((line, idx) => {
                    const newWac =
                      pricingMode === 'latest'
                        ? line.unitPrice
                        : computeWac(line.currentQty, line.currentPurchasePrice, line.quantity, line.unitPrice);
                    const suggestedSale =
                      newWac > 0 ? Math.round((newWac * (1 + markupPercent / 100)) / 10_000) * 10_000 : line.currentSalePrice;
                    return (
                      <tr key={line.key}>
                        <td>
                          <input
                            value={line.productName}
                            onChange={(e) =>
                              setPurchaseLines((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, productName: e.target.value } : r)),
                              )
                            }
                            style={{ minWidth: 170 }}
                          />
                          <small className="muted" style={{ display: 'block', marginTop: 2 }}>
                            <span dir="ltr">{line.barcode || 'بدون بارکد'}</span>
                            {line.brandName ? ` · ${line.brandName}` : ''}
                            {line.matched ? ' · موجود در انبار' : ' · جدید'}
                          </small>
                        </td>
                        <td>{line.currentQty.toLocaleString('fa-IR')}</td>
                        <td>
                          <input
                            type="number"
                            min={1}
                            value={line.quantity}
                            onChange={(e) =>
                              setPurchaseLines((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, quantity: Math.max(1, Number(e.target.value) || 1) } : r)),
                              )
                            }
                            style={{ width: 72 }}
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            min={0}
                            value={line.unitPrice}
                            onChange={(e) => {
                              const val = Math.max(0, Number(e.target.value) || 0);
                              const nextWac =
                                pricingMode === 'latest'
                                  ? val
                                  : computeWac(line.currentQty, line.currentPurchasePrice, line.quantity, val);
                              const nextSale =
                                nextWac > 0 ? Math.round((nextWac * (1 + markupPercent / 100)) / 10_000) * 10_000 : line.currentSalePrice;
                              setPurchaseLines((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, unitPrice: val, suggestedSalePrice: nextSale } : r)),
                              );
                            }}
                            style={{ width: 120 }}
                          />
                        </td>
                        <td>
                          <strong>{formatRial(newWac)}</strong>
                          {line.currentPurchasePrice > 0 && (
                            <small className="muted" style={{ display: 'block' }}>
                              قبلی: {formatRial(line.currentPurchasePrice)}
                            </small>
                          )}
                        </td>
                        <td>
                          <input
                            type="number"
                            min={0}
                            value={suggestedSale}
                            onChange={(e) => {
                              const val = Math.max(0, Number(e.target.value) || 0);
                              setPurchaseLines((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, suggestedSalePrice: val } : r)),
                              );
                            }}
                            style={{ width: 120 }}
                          />
                        </td>
                        <td><strong>{formatRial(line.quantity * line.unitPrice)}</strong></td>
                        <td>
                          <button
                            type="button"
                            className="row-action"
                            onClick={() => setPurchaseLines((prev) => prev.filter((_, i) => i !== idx))}
                          >
                            حذف
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {purchaseLines.length === 0 && (
                    <tr><td colSpan={8} className="muted">بارکد اسکن کنید یا فایل اکسل/CSV تأمین‌کننده را بارگذاری نمایید.</td></tr>
                  )}
                </tbody>
              </table>
            </div>

            {purchaseLines.length > 0 && (
              <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <span>مبلغ پرداختی نقدی (ریال):</span>
                  <input
                    value={paidAmount}
                    onChange={(e) => setPaidAmount(e.target.value)}
                    style={{ width: 160 }}
                  />
                </label>
                <button type="submit" className="primary" disabled={purchaseSaving}>
                  <Icon name="check" size={16} /> {purchaseSaving ? 'در حال ثبت...' : 'ثبت فاکتور خرید + افزایش خودکار موجودی و WAC'}
                </button>
              </div>
            )}
          </form>
        </div>
      )}
    </div>
  );
}
