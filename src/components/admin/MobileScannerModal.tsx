import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Flashlight, ImagePlus, ScanLine, TextCursorInput, X } from 'lucide-react';
import jsQR from 'jsqr';

interface MobileScannerModalProps {
  open: boolean;
  onClose: () => void;
  onDetected: (code: string, source: 'barcode' | 'qr' | 'ocr') => void;
  title?: string;
}

function cleanScanValue(raw: string): string {
  return String(raw || '').replace(/[\s\u200B-\u200D\uFEFF]+/g, '').trim();
}

function extractBarcodeCandidatesFromOcr(text: string): string[] {
  const cleaned = String(text || '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  const candidates: string[] = [];
  const seen = new Set<string>();
  const add = (val: string) => {
    const v = val.trim();
    if (!v || v.length < 4 || seen.has(v)) return;
    seen.add(v);
    candidates.push(v);
  };

  // Prefer contiguous EAN/UPC numbers (8..14 digits) even if OCR inserted small spaces
  const spacedDigits = cleaned.replace(/(\d)\s+(?=\d)/g, '$1');
  const numMatches = spacedDigits.match(/\b\d{8,14}\b/g) || [];
  for (const m of numMatches) add(m);

  // Also grab shorter numeric or SKU-like tokens (e.g. JS-0001, 56867, 2000000000015)
  const tokenMatches = cleaned.match(/[A-Za-z0-9][A-Za-z0-9_-]{3,28}/g) || [];
  for (const t of tokenMatches) {
    if (/\d/.test(t)) add(t);
  }
  return candidates.slice(0, 6);
}

async function detectCodeFromCanvas(canvas: HTMLCanvasElement): Promise<{ code: string; source: 'barcode' | 'qr' } | null> {
  const BD = (window as any).BarcodeDetector;
  if (typeof BD === 'function') {
    try {
      const detector = new BD({
        formats: ['qr_code', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf'],
      });
      const results = await detector.detect(canvas);
      if (Array.isArray(results) && results.length > 0 && results[0]?.rawValue) {
        const fmt = String(results[0].format || '');
        return {
          code: cleanScanValue(results[0].rawValue),
          source: fmt === 'qr_code' ? 'qr' : 'barcode',
        };
      }
    } catch {
      // Fallback to pure-JS QR below
    }
  }

  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (ctx && canvas.width > 0 && canvas.height > 0) {
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const qr = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
      if (qr?.data) {
        return { code: cleanScanValue(qr.data), source: 'qr' };
      }
    }
  } catch {
    // Ignore decode errors on noisy frames
  }
  return null;
}

export function MobileScannerModal({ open, onClose, onDetected, title = 'مسح QR أو باركود بالكاميرا' }: MobileScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const busyScanRef = useRef(false);

  const [status, setStatus] = useState('جاري فتح كاميرا الموبايل...');
  const [error, setError] = useState('');
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrCandidates, setOcrCandidates] = useState<string[]>([]);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  const stopCamera = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try { t.stop(); } catch {}
      });
      streamRef.current = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  const handleSuccess = useCallback((code: string, source: 'barcode' | 'qr' | 'ocr') => {
    const clean = cleanScanValue(code);
    if (!clean) return;
    stopCamera();
    try { navigator.vibrate?.(60); } catch {}
    onDetected(clean, source);
    onClose();
  }, [onClose, onDetected, stopCamera]);

  const runOcrOnCanvas = useCallback(async (canvas: HTMLCanvasElement) => {
    setOcrBusy(true);
    setError('');
    setOcrCandidates([]);
    setStatus('جاري تحليل الصورة بـ OCR لاستخراج الباركود...');
    try {
      const { createWorker } = await import('tesseract.js');
      const worker = await createWorker('eng');
      try {
        await worker.setParameters({
          tessedit_char_whitelist: '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_. ',
        } as any);
        const res = await worker.recognize(canvas);
        const text = String(res?.data?.text || '');
        const found = extractBarcodeCandidatesFromOcr(text);
        if (!found.length) {
          setStatus('لم يظهر رقم باركود واضح في الصورة. قرّب الكاميرا أو جرّب إضاءة أوضح.');
          setError('OCR لم يلتقط أرقاماً واضحة.');
        } else if (found.length === 1) {
          handleSuccess(found[0], 'ocr');
        } else {
          setOcrCandidates(found);
          setStatus(`تم استخراج ${found.length} أرقام محتملة — اضغط على الباركود الصحيح:`);
        }
      } finally {
        await worker.terminate().catch(() => {});
      }
    } catch (err: any) {
      setError(err?.message || 'تعذر تشغيل OCR على هذا الجهاز.');
      setStatus('يمكنك التصوير أو البحث اليدوي بالرقم.');
    } finally {
      setOcrBusy(false);
    }
  }, [handleSuccess]);

  const captureFrameCanvas = useCallback((): HTMLCanvasElement | null => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.readyState < 2 || !video.videoWidth) return null;
    const maxW = 1024;
    const scale = Math.min(1, maxW / video.videoWidth);
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas;
  }, []);

  useEffect(() => {
    if (!open) {
      stopCamera();
      setOcrCandidates([]);
      setError('');
      setOcrBusy(false);
      return;
    }

    let cancelled = false;
    setError('');
    setOcrCandidates([]);
    setStatus('جاري فتح كاميرا الموبايل...');

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('الكاميرا المباشرة غير مدعومة في هذا المتصفح. استخدم زر «تصوير / رفع صورة».');
        setStatus('جاهز لالتقاط صورة وتحليلها بـ OCR أو قراءة QR.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const track = stream.getVideoTracks()[0];
        const caps = (track?.getCapabilities?.() || {}) as Record<string, unknown>;
        setTorchSupported(Boolean(caps?.torch));

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setStatus('وجّه الكاميرا نحو QR أو الباركود — أو اضغط «مسح بالـ OCR» لقراءة الأرقام.');

        timerRef.current = window.setInterval(async () => {
          if (cancelled || busyScanRef.current || ocrBusy) return;
          busyScanRef.current = true;
          try {
            const c = captureFrameCanvas();
            if (!c) return;
            const hit = await detectCodeFromCanvas(c);
            if (hit?.code && !cancelled) {
              handleSuccess(hit.code, hit.source);
            }
          } finally {
            busyScanRef.current = false;
          }
        }, 280);
      } catch (err: any) {
        setError(err?.name === 'NotAllowedError'
          ? 'تم رفض إذن الكاميرا — اسمح للكاميرا من إعدادات المتصفح أو استخدم «تصوير / رفع صورة».'
          : (err?.message || 'تعذر تشغيل الكاميرا — استخدم «تصوير / رفع صورة».'));
        setStatus('جاهز لتحليل صورة من الكاميرا.');
      }
    };

    void start();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [captureFrameCanvas, handleSuccess, ocrBusy, open, stopCamera]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()?.[0];
    if (!track) return;
    try {
      const next = !torchOn;
      await track.applyConstraints({ advanced: [{ torch: next } as any] });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const handleCaptureOcr = async () => {
    const c = captureFrameCanvas();
    if (!c) {
      fileRef.current?.click();
      return;
    }
    const instant = await detectCodeFromCanvas(c);
    if (instant?.code) {
      handleSuccess(instant.code, instant.source);
      return;
    }
    await runOcrOnCanvas(c);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const imgUrl = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = imgUrl;
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('تعذر قراءة الصورة.'));
      });
      const canvas = canvasRef.current || document.createElement('canvas');
      const maxW = 1280;
      const scale = Math.min(1, maxW / (img.naturalWidth || 1280));
      canvas.width = Math.round((img.naturalWidth || 1280) * scale);
      canvas.height = Math.round((img.naturalHeight || 720) * scale);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      const instant = await detectCodeFromCanvas(canvas);
      if (instant?.code) {
        handleSuccess(instant.code, instant.source);
        return;
      }
      await runOcrOnCanvas(canvas);
    } catch (err: any) {
      setError(err?.message || 'تعذر معالجة الصورة.');
    } finally {
      URL.revokeObjectURL(imgUrl);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[120] bg-black/80 flex items-center justify-center p-3" dir="rtl">
      <div className="w-full max-w-md rounded-2xl bg-slate-950 text-white overflow-hidden shadow-2xl border border-slate-700">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
          <div className="flex items-center gap-2 font-bold text-sm">
            <Camera className="w-4 h-4 text-emerald-400" />
            <span>{title}</span>
          </div>
          <div className="flex items-center gap-2">
            {torchSupported && (
              <button
                type="button"
                onClick={() => void toggleTorch()}
                className={`p-1.5 rounded-lg border ${torchOn ? 'bg-amber-400 text-slate-950 border-amber-300' : 'border-slate-700 text-slate-200'}`}
                aria-label="فلاش الكاميرا"
              >
                <Flashlight className="w-4 h-4" />
              </button>
            )}
            <button type="button" onClick={onClose} className="p-1.5 rounded-lg border border-slate-700 hover:bg-slate-800" aria-label="إغلاق الكاميرا">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="relative bg-black aspect-[4/3] flex items-center justify-center overflow-hidden">
          <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
          <div className="pointer-events-none absolute inset-6 border-2 border-emerald-400/80 rounded-2xl shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]">
            <div className="w-full h-0.5 bg-emerald-400/90 absolute top-1/2 animate-pulse" />
          </div>
          <canvas ref={canvasRef} className="hidden" />
        </div>

        <div className="p-4 space-y-3">
          <p className="text-xs text-slate-200 flex items-center gap-1.5">
            <ScanLine className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{status}</span>
          </p>
          {error && <p role="alert" className="text-xs text-rose-300 bg-rose-950/60 border border-rose-800 rounded-xl px-3 py-2">{error}</p>}

          {ocrCandidates.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold text-amber-300">اختر الباركود المستخرج بالـ OCR:</p>
              <div className="flex flex-wrap gap-2">
                {ocrCandidates.map((cand) => (
                  <button
                    key={cand}
                    type="button"
                    onClick={() => handleSuccess(cand, 'ocr')}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-mono font-bold"
                  >
                    {cand}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={ocrBusy}
              onClick={() => void handleCaptureOcr()}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-3 py-2.5 text-xs font-bold"
            >
              <TextCursorInput className="w-4 h-4" />
              <span>{ocrBusy ? 'جاري OCR...' : 'التقاط ومسح بـ OCR'}</span>
            </button>
            <button
              type="button"
              disabled={ocrBusy}
              onClick={() => fileRef.current?.click()}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 disabled:opacity-50 px-3 py-2.5 text-xs font-bold"
            >
              <ImagePlus className="w-4 h-4" />
              <span>تصوير / رفع صورة</span>
            </button>
          </div>
          <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void handleFileChange(e)} />
          <p className="text-[11px] text-slate-400">
            يدعم QR والباركود مباشرةً على الكاميرا، مع معالجة الصور بـ OCR لتحويل الرقم المطبوع إلى باركود عند عدم وجود QR.
          </p>
        </div>
      </div>
    </div>
  );
}
