# Ronda de cuentas ficticias · 777 Legaltech

Esta ronda prueba el programa sin cuentas, correos ni expedientes reales. Se ejecuta contra servicios oficiales temporales en el mismo computador. No usa el portal privado alojado, no habilita el portal de clientes de QA y no toca producción.

```sh
LEGALTECH_SYNTHETIC_ROSTER=1 bash tools/qa/native-services/run.sh
```

El ensayo de personal abarca cinco abogados y un administrador: titular y asignado de un mismo expediente, titular de otro expediente de la misma firma, abogado sin asignación, abogado de otra firma y administrador de la primera. Comprueba doble acceso, autenticador, visibilidad de expedientes y documentos, y bitácora reservada al administrador de su firma.

El ensayo de clientes usa dos cuentas distintas. Comprueba que cada una solo recibe la conversación autorizada de su expediente, que un adjunto se puede recuperar íntegro y que retirar un acceso no afecta al otro cliente. El ensayo usa un perfil auxiliar ficticio para gestionar esos accesos. Los datos y las sesiones son temporales, sin correo externo.

Esta prueba verifica controles del programa. No reemplaza la ronda de aceptación desde los dispositivos del despacho, no autoriza altas reales ni habilita la atención de clientes en producción.
