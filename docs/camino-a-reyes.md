# Camino a Reyes · TS Community Brawl

El calendario vive en https://niveles.tscommunity.es/navidad. El bot publicará un aviso diario en el canal configurado. No incluye menciones. El botón **Ver mi misión** responde solo a quien lo pulsa y permite consultar de nuevo o reclamar. El botón **Calendario** abre la web. Ambas vías usan la misma cuenta de Discord y el mismo registro de cobros.

## Activación

1. Comprobar la conexión habitual con MongoDB, Discord, OAuth y UnbelievaBoat. Ejecutar `node scripts/check-christmas.js` desde la raíz con el entorno del bot. Solo consulta los objetos de la tienda.
2. En Discord, comprobar que el bot puede ver el canal, publicar y gestionar Elfo Navideño y Distintivo Invernal. Ambos roles deben quedar por debajo del bot. Los canales para las misiones de mensajes deben conceder XP.
3. En UnbelievaBoat ambos objetos de la tienda cuestan 10.000, se aplican al comprar, dan solo el rol correspondiente y no van al inventario. El único requisito de cada uno debe ser «no tener ninguno». Para Elfo se excluyen los cinco rangos de Navidad y para Distintivo se excluye el propio Distintivo. Los IDs corresponden a `eventRoleIds` en el orden de la configuración actual. Si falla la validación del pack, el primer aviso no se envía.
4. Si el staff ya creó el pack de 30, indicar su código en `TS_NAVIDAD_DROP` **antes de arrancar**. Debe cubrir hasta las 18:00 del 25, sin reservas, con 75.000 monedas y una unidad de cada objeto. El enlace original redirige al calendario y se conservan los cobros. Si solo se acordó el pack, dejar la variable vacía. Se crea una sola vez al abrir. No crear un segundo drop manual ni cambiar el código durante el evento.
5. Aplicar las siguientes variables al bot y reiniciarlo con el entorno actualizado. Ambos interruptores están desactivados por defecto. El segundo solo controla los avisos.

```dotenv
TS_NAVIDAD_2026=1
TS_NAVIDAD_AVISOS=1
TS_NAVIDAD_HORA=18:00
TS_NAVIDAD_CANAL=1585375388778102904
```

El bot revisa la hora cada 30 segundos. Si se reinicia, puede recuperar el aviso durante la primera hora del regalo. Una reserva en MongoDB y un identificador de Discord evitan repetirlo. La participación se registra desde la apertura mientras el bot está operativo. El calendario no reconstruye actividad anterior al despliegue. Mantener el horario fijo.

## Misiones y premios

Cada fecha comienza a las 18:00 de Madrid y termina al abrir la siguiente. La última acaba el 6 de enero a las 23:59, antes del cierre de la economía. Los días anteriores no son recuperables. Las misiones no requieren inscripción. Solo cuentan mensajes que dan XP, excluidos los prefijos de comando habituales. Una misma publicación ajena solo cuenta una vez en las reacciones. La actividad no cambia los récords ni otorga XP adicional.

| Fecha | Misión | Monedas |
| --- | --- | ---: |
| 24 dic | 3 mensajes | 75.000 y dos roles |
| 25 dic | 3 reacciones | 20.000 |
| 26 dic | 5 mensajes | 5.000 |
| 27 dic | 2 canales | 10.000 |
| 28 dic | 4 reacciones | 5.000 |
| 29 dic | 8 mensajes | 5.000 |
| 30 dic | 2 canales | 5.000 |
| 31 dic | 5 mensajes | 10.000 |
| 1 ene | 3 reacciones | 15.000 |
| 2 ene | 6 mensajes | 5.000 |
| 3 ene | 2 canales | 10.000 |
| 4 ene | 4 reacciones | 5.000 |
| 5 ene | 8 mensajes | 10.000 |
| 6 ene | 3 mensajes | 20.000 |

El primer día hay 30 plazas por orden de reclamación. Completar la misión no reserva plaza. Si el usuario tiene Elfo o un rango superior recibe 10.000 monedas en su lugar. Lo mismo si tiene el Distintivo. Los 13 días siguientes suman 125.000 por persona y no tienen cupo. Todo se abona al banco navideño.

## Incidencias y cierre

Revisar los registros con prefijo `[navidad]` y los documentos `pending` de `christmas_2026` si un pago o envío queda sin confirmar. Las claves de actividad son `mission:día:usuario`, las de cobro `día:usuario` y las de envío `notice:día`. No se guarda texto de mensajes. Los recibos de apertura están en el drop habitual. Contrastar antes con el historial del banco o del canal para evitar duplicados. Si la API rechazó inequívocamente un pago normal se puede reintentar. Ante un resultado incierto el cobro queda bloqueado para revisión.

Desactivar los dos interruptores y dejar terminar las entregas pendientes antes de restaurar la economía normal. Comprobar los últimos cobros y resolver incidencias antes de archivar los datos.

## Pruebas

`node --test tests/christmas.test.js` ejecuta los casos básicos. Para la integración, usar `STAFF_TEST_MONGO=mongodb://127.0.0.1:27017 node --test tests/christmas.test.js` con un MongoDB local de pruebas. Los tests generan y eliminan únicamente sus bases temporales. Los envíos y las llamadas a UnbelievaBoat se simulan.
