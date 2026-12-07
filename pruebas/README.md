# Pruebas del prototipo

La web no requiere instalar dependencias. Para repetir la suite automatizada de prueba, instala Playwright y su navegador en un entorno de desarrollo y ejecuta `node pruebas/navegador.cjs` desde la carpeta raíz. Si Chromium ya está instalado, puedes indicar su ejecutable mediante la variable de entorno `CHROMIUM`.

La suite abre `index.html` desde el disco, prueba los cuatro perfiles y valida los flujos de ingreso/salida, consultas incorrectas, credencial QR descargable, manipulación del token, cámara con un cuadro sintético, inactivación, aforo, asociación, cuentas de vigilancia, reporte PDF y persistencia. No usa datos reales.

La prueba de cámara usa video sintético; no comprueba el permiso ni la cámara de un teléfono físico. Para revisarlos, abre el prototipo en un contexto compatible, concede permiso, muestra el PNG de la credencial desde otra pantalla y escanéalo.
