# Gimnasio

App personal (PWA) para registrar rutina de gimnasio, pesos y repeticiones, comidas y deportes (fútbol, tenis).

- Funciona sin servidor: los datos se guardan en el celular (localStorage). Backup desde Ajustes.
- Se instala en iPhone desde Safari: Compartir → Agregar a inicio.
- La rutina por defecto está en `routine.json` (días → ejercicios en orden con `id`, `name`, `sets`, `reps`, `rest`, `notes` opcional, `weighted: false` para ejercicios sin peso e `increment` opcional en kg para la sugerencia de progresión).
- Al cambiar archivos, subir la versión de `CACHE` en `sw.js` para que el celular tome la actualización.

## Conexión con el entrenador

"Enviar al entrenador" sube `datos.json` a un repo privado (por defecto `Battlenet84/gimnasio-datos`) usando un token fine-grained guardado solo en el celular. Desde ese repo la app lee:

- `revision.md`: mensaje de la revisión semanal, se muestra en la pestaña Semana.
- `rutina.json`: si existe y es válida, reemplaza la rutina del celular.
- `salud/AAAA-MM-DD.json`: lo sube el atajo de Apple Salud (sueño, VFC, FC en reposo, entrenamientos del Watch). Los entrenamientos del Watch aparecen en Deportes para etiquetarlos.
- `entradas/*.json`: lo suben los atajos de carga rápida (`{"tipo":"deporte","deporte","fecha","minutos","intensidad","nota"}` o `{"tipo":"comida","comida","fecha","texto","proteina"}`). La app los importa una sola vez.

Imágenes de ejercicios: [Free Exercise DB](https://github.com/yuhonas/free-exercise-db) (dominio público, Unlicense). Cada ejercicio de `routine.json` puede tener `images` (inicio y final) y `start` (peso sugerido para la primera vez).
