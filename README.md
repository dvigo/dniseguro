# DNISeguro

**Recorta, censura y sella copias de tu DNI directamente en el navegador, sin subir ningún archivo a ningún servidor.**

🌐 **Demo en vivo:** [https://dvigo.github.io/dniseguro/](https://dvigo.github.io/dniseguro/)

---

## ¿Por qué existe DNISeguro?

Enviar una foto sin proteger del DNI (para un alquiler, una reserva de hotel, un contrato de suministros o una recogida de paquetería) expone tus datos a suplantaciones de identidad, créditos fraudulentos o altas no autorizadas.

Tanto la **Policía Nacional** como la **Agencia Española de Protección de Datos (AEPD)** recomiendan proteger las copias antes de compartirlas: convertirlas a blanco y negro, añadir una marca de agua indicando el destinatario o motivo concreto y ocultar los campos innecesarios (principio de minimización de datos del RGPD, art. 5.1.c).

**DNISeguro** automatiza todo ese proceso en segundos y de forma 100 % privada en tu dispositivo.

---

## Características principales

- **🔒 100 % local y auditable:** Sin backend, sin bases de datos, sin analíticas y sin dependencias externas (cero CDNs, cero librerías de terceros).
- **🛡️ Política de seguridad estricta (CSP):** La página declara `connect-src 'none'`, bloqueando a nivel de navegador cualquier envío de datos por red.
- **🧹 Eliminación automática de metadatos EXIF/GPS:** Al exportar, la imagen se vuelve a renderizar desde cero en HTML5 Canvas, eliminando ubicación GPS, modelo de cámara y fecha original.
- **✂️ Recorte no destructivo:** Encuadra fotos hechas con el móvil usando la proporción oficial del DNI (`85,6 × 54 mm`, ISO/IEC 7810 ID-1) o en modo libre, con opción de reajustar o restablecer el original sin perder calidad.
- **⬛ Censura / enmascaramiento interactivo:** Arrastra sobre el documento para tapar datos sensibles en modo **Sólido** (irreversible), **Pixelado** o **Desenfoque**, con borrado selectivo y deshacer (`Ctrl+Z`).
- **💧 Marca de agua legal personalizable:** Texto configurable (`COPIA SOLO PARA: [MOTIVO] · [FECHA]`) con accesos rápidos (*Alquiler, Hotel, Luz/Telefonía, Banco, Paquetería*), modos *Mosaico*, *Central* y *Doble cruz*, opacidad, tamaño, ángulo, densidad y color.
- **🪪 Anverso y reverso:** Soporta ambas caras, rotación de 90° (conservando recorte y máscaras), arrastrar y soltar, pegado con `Ctrl+V`, cámara móvil y botón *Ver original* para comparar antes/después.
- **📄 Exportación lista para enviar:** Descarga en **PDF (A4)** generado íntegramente en JavaScript puro, o en **JPG / PNG** (por separado o combinados en una sola imagen).
- **🧪 DNI de ejemplo integrado:** Permite probar todas las herramientas al instante con un documento ficticio.

---

## Guía rápida de validez legal

Para que la copia siga siendo válida legalmente y a la vez reduzca al mínimo el riesgo de fraude:

| Mantener legible | Ocultar si el trámite no lo exige |
| --- | --- |
| Nombre y apellidos completos | **Firma manuscrita** (muy usada en suplantaciones) |
| Número de DNI y letra | **Código CAN** y **número de soporte (IDESP)** |
| Fecha de validez (si deben comprobar vigencia) | **Fotografía** (si no se requiere identificación visual) |
| — | **Domicilio y filiación** (en el reverso) |

Además, mantén activadas las opciones por defecto de **Escala de grises (Blanco y Negro)** y **Marca de agua en mosaico** indicando el motivo concreto y la fecha.

---

## Arquitectura y garantías técnicas

El proyecto es deliberadamente sencillo para que cualquiera pueda revisar todo el código en pocos minutos:

```text
.
├── index.html   # Estructura de la aplicación y cabecera CSP estricta
├── styles.css   # Interfaz responsiva (sin fuentes ni recursos externos)
└── app.js       # Motor Canvas (recorte, máscaras, marca de agua y generador PDF 1.4)
```

- **Sin paso de compilación:** HTML, CSS y JavaScript estándar.
- **Sin almacenamiento persistente:** No se usa `localStorage`, `sessionStorage`, `IndexedDB` ni cookies. Al pulsar **Limpiar memoria** o cerrar la pestaña, todos los datos desaparecen de la RAM.

---

## Uso local

Puedes usar la versión publicada en [dvigo.github.io/dniseguro](https://dvigo.github.io/dniseguro/) o ejecutarlo localmente sin conexión:

1. Clona o descarga el repositorio:
   ```bash
   git clone https://github.com/dvigo/dniseguro.git
   cd dniseguro
   ```
2. Abre `index.html` directamente en tu navegador, o levanta un servidor estático local:
   ```bash
   python3 -m http.server 8080
   ```
   y abre `http://localhost:8080`.
