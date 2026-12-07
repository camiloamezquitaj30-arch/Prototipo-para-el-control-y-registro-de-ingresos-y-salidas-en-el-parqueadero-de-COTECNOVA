'use strict';

const QRReader = (() => {
  let stream;
  let timer;
  let epoch = 0;
  function stop() {
    epoch++;
    clearTimeout(timer);
    stream?.getTracks().forEach(track => track.stop());
    stream = null;
  }
  function reader() {
    if (typeof jsQR === 'function') {
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d', { willReadFrequently: true });
      return async source => {
        const w = source.videoWidth || source.width, h = source.videoHeight || source.height;
        const ratio = Math.min(1, 900 / Math.max(w, h));
        canvas.width = Math.max(1, Math.round(w * ratio));
        canvas.height = Math.max(1, Math.round(h * ratio));
        context.drawImage(source, 0, 0, canvas.width, canvas.height);
        const frame = context.getImageData(0, 0, canvas.width, canvas.height);
        return jsQR(frame.data, frame.width, frame.height, { inversionAttempts: 'attemptBoth' })?.data || '';
      };
    }
    if ('BarcodeDetector' in window) {
      const detector = new BarcodeDetector({ formats: ['qr_code'] });
      return async source => (await detector.detect(source))[0]?.rawValue || '';
    }
    throw new Error('Este navegador no admite el lector QR. Pega el token o usa la búsqueda manual.');
  }
  async function start(video, onCode, onError) {
    stop();
    const expected = epoch;
    try {
      const scan = reader();
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('La cámara requiere un navegador compatible y una conexión HTTPS, localhost o un archivo local admitido.');
      const opened = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      if (expected !== epoch || !video.isConnected) {
        opened.getTracks().forEach(track => track.stop());
        return;
      }
      stream = opened;
      video.srcObject = stream;
      await video.play();
      const tick = async () => {
        if (expected !== epoch || !video.isConnected) return;
        let value = '';
        try { if (video.readyState >= 2) value = await scan(video); } catch { /* Sigue con el siguiente cuadro. */ }
        if (expected !== epoch) return;
        if (value) {
          stop();
          onCode(value);
        } else {
          timer = setTimeout(tick, 180);
        }
      };
      void tick();
    } catch (error) {
      if (expected !== epoch) return;
      stop();
      onError(['NotAllowedError', 'NotFoundError', 'NotReadableError'].includes(error.name)
        ? 'No se pudo usar la cámara. Revisa el permiso o carga una imagen del QR.' : error.message);
    }
  }
  async function image(file) {
    if (!file || !file.type.startsWith('image/') || file.size > 12 * 1024 * 1024) {
      throw new Error('Selecciona una imagen de hasta 12 MB.');
    }
    const bitmap = await createImageBitmap(file);
    try {
      const value = await reader()(bitmap);
      if (!value) throw new Error('No se encontró un código QR legible en la imagen.');
      return value;
    } finally {
      bitmap.close();
    }
  }
  return { stop, start, image };
})();
