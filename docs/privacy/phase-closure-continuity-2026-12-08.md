# Continuidad de cierre — 8 de diciembre de 2026 (Panamá)

Base verificada: master `a11f2506a9e14a56585ad35a6203077bb1d54e35`, PR #198.
Este documento no certifica el lanzamiento ni sustituye el expediente #158.

## Remediación histórica ejecutada

El propietario solicitó terminar las fases después de revisar el alcance de la
remediación. Se verificó una sola proyección checkout vinculada a Order con una
referencia de comprobante duplicada. El script
`scripts/privacy/remediate-historical-proof-note.sql` bloquea ambas filas,
requiere exactamente una línea idéntica a la referencia original y un único
marcador sensible, conserva el resto de la nota y verifica la escritura.

Primero se ejecutó con ROLLBACK; después se ejecutó con COMMIT. Ambas ejecuciones
aprobaron sus verificaciones. La lectura independiente posterior confirmó:

- Cero marcadores de comprobantes en notas operativas.
- Un objeto en payment-proofs, que sigue privado.
- Un pedido conserva su comprobante original.

Después se ejecutaron siete escenarios sintéticos en tablas temporales del
proyecto Restore-Test, con rollback final: caso válido, duplicado repetido,
marcador adicional, referencia distinta, ausencia de nota legítima, origen
incorrecto y alcance de dos filas. Todos aprobaron; cada rechazo conservó las
filas originales. No se modificaron datos persistentes de Restore-Test.

No se eliminaron archivos. Se retiró únicamente la copia de la referencia; la
referencia original sigue disponible en el pedido. El script es una remediación
de una sola ejecución: después del cierre debe rechazar una repetición por
alcance inesperado. No incluirlo en migraciones ni en CI de producción.

## Requisitos que aún no están certificados

- MFA: consulta actual devuelve dos administradores activos, uno enrolado. El
  propietario confirmó disponer de los recursos externos; aún falta resolver la
  diferencia y comprobar enforcement sin bloquear el acceso administrativo.
- Clasificación: dos objetos general carecen de finalidad acreditada. No inferir
  contenido ni autorizar eliminación por su antigüedad.
- Sentry: falta evidencia de configuración efectiva, retención, Replay y acceso.
- Fiscalidad y hardware: el propietario indicó disponibilidad; faltan resultados
  concretos y evidencia de los criterios aplicables.
- Ciclo comercial: las suites parciales no sustituyen el recorrido personal
  completo ni las pruebas QR/NFC físicas.
- Capacidad: una muestra de conexiones y espacio no es una prueba de carga.

## Recuperación sin resurrección: contrato de implementación pendiente

La restauración actual verifica igualdad con el snapshot. No aplica eliminaciones
ni revocaciones posteriores. Su PASS acredita restauración aislada, no permiso
para abrir el destino al tráfico.

El registro independiente debe sobrevivir tanto a la restauración de producción
como al borrado periódico del proyecto Restore-Test. Ese proyecto no puede ser
el único almacén del registro. Antes de implementarlo se debe establecer un
almacén durable independiente y su identidad de servicio de mínimo privilegio.

Contrato mínimo:

1. Registrar eventos cifrados y autenticados de eliminación/revocación con
   identificadores mínimos, secuencia y hora; sin fotos, correo ni datos médicos.
2. Confirmar persistencia externa antes de declarar una eliminación completada;
   tolerar reintentos y fallos parciales mediante idempotencia.
3. Cubrir todos los escritores de revocaciones, no solamente SafeDelete.
4. Conservar eventos durante el horizonte de todas las copias recuperables más
   margen documentado. No fijar una retención legal por inferencia.
5. Restaurar aislado, verificar integridad, reconciliar eventos hasta un corte
   fresco, verificar Auth/sesiones, perfiles, chips, Storage y evidencias legales.
6. Bloquear apertura al tráfico si falta historial, integridad, cobertura temporal
   o clasificación de un objeto. Registrar evidencia agregada sin identificadores.
7. Probar backup → borrado/revocación → restore antiguo → reconciliación y rechazo
   de accesos antiguos. Incluir registro ausente, manipulado, atrasado y replay.

Este contrato aún no está implementado ni certificado. Requiere infraestructura
independiente y credenciales de servicio configuradas por un canal seguro.

## Alcance de cierres históricos

Los documentos Block 6 y Block 7 conservan cierres de septiembre y condiciones
explícitas previas al GO comercial. Preservar su evidencia histórica. No interpretar
esos cierres como resolución de los pendientes encontrados en diciembre.

PR #194 continúa diferido; no reactivar compras corporativas como parte del
lanzamiento personal. PR #198 permanece certificado y no necesita una nueva
ejecución por esta reparación de datos delimitada.
