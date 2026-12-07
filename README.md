# Gimnasio

App personal (PWA) para registrar rutina de gimnasio, pesos y repeticiones, comidas y deportes (fútbol, tenis).

- Funciona sin servidor: los datos se guardan en el celular (localStorage). Backup desde Ajustes.
- Se instala en iPhone desde Safari: Compartir → Agregar a inicio.
- La rutina vive en `routine.json` (días → ejercicios con `id`, `name`, `sets`, `reps`, `rest`, `notes` opcional y `weighted: false` para ejercicios sin peso). También se puede cargar otra rutina desde Ajustes.
- Al cambiar archivos, subir la versión de `CACHE` en `sw.js` para que el celular tome la actualización.
