# Parqueadero COTECNOVA

Prototipo web académico para el control de acceso y el registro de entradas y salidas vehiculares en el parqueadero de COTECNOVA.

## ¿Qué incluye?

- **Autogestión vehicular:** registro de vehículos propios y compartidos, gestión de permisos y generación de credenciales QR.
- **Portería:** consulta por QR o por placa y cédula del conductor, registro de entradas, rechazos y salidas, control de los 80 cupos y bloqueo de ingresos duplicados.
- **Administración:** creación, actualización, activación y desactivación de cuentas de vigilancia.
- **Vicerrectoría:** consulta de reportes de afluencia y ocupación, con descarga en PDF.

## Cómo abrir el prototipo

1. Descarga el repositorio como ZIP y descomprímelo por completo.
2. Abre `index.html` en el navegador. No necesitas instalar dependencias ni usar Visual Studio Code.

## Archivos principales

- `index.html` y archivos CSS y JavaScript: interfaz y funcionamiento del prototipo.
- `vendor/`: bibliotecas incluidas, como **jsQR** para la lectura de códigos QR y **pdf-lib** para generar reportes en PDF.

## Alcance de la demostración

El prototipo usa datos ficticios y guarda los registros localmente en el navegador mediante `localStorage`. No se conecta a la base de datos institucional ni sincroniza los registros entre dispositivos.
