# DNISeguro

Utilidad web 100 % local para recortar, enmascarar, añadir marca de agua y proteger copias del DNI antes de enviarlas, manteniendo su validez legal según las recomendaciones de la Policía Nacional y la AEPD.

## Características principales

- **100 % en el navegador (cero servidores):** Todo el procesamiento se realiza en memoria local mediante HTML5 Canvas. Incluye política CSP estricta (`connect-src 'none'`) para garantizar que ningún dato puede salir del dispositivo.
- **Sin metadatos EXIF/GPS:** Las copias exportadas se renderizan desde cero, eliminando ubicación, fecha original y datos de cámara.
- **Recorte no destructivo:** Recorta fotos tomadas con el móvil ajustando manualmente o con la proporción oficial del DNI (`85,6 × 54 mm`), con opción de reajustar o restablecer el original sin perder calidad.
- **Marca de agua personalizable:** Prefijo legal, motivo/destinatario con accesos rápidos (alquiler, hotel, suministros, banco, paquetería), fecha automática, distribución en mosaico / banda central / doble cruz, opacidad, tamaño, ángulo y color.
- **Censura interactiva (enmascaramiento):** Permite ocultar datos sensibles no necesarios (firma manuscrita, código CAN, número de soporte, fotografía o domicilio) en modo **Sólido** (irreversible), **Pixelado** o **Desenfoque**, con deshacer (`Ctrl+Z`) y borrado selectivo.
- **Protección visual:** Conversión a blanco y negro (escala de grises), ajuste de contraste y banda inferior de seguridad.
- **Anverso y reverso:** Soporta ambas caras, rotación de 90° (conservando recorte y zonas censuradas), pegado desde portapapeles (`Ctrl+V`), cámara en móvil y descarga en **PDF (A4)**, **JPG** o **PNG** (por separado o combinados).
- **DNI de ejemplo integrado:** Botón para probar todas las funciones al instante con un documento ficticio.

## Uso

Al no tener dependencias externas ni paso de compilación, puedes:

1. Abrir directamente [`index.html`](./index.html) en cualquier navegador moderno, o
2. Servir la carpeta con cualquier servidor estático (por ejemplo `python3 -m http.server 8080`) o desplegarla en GitHub Pages / Cloudflare Pages / Netlify.
