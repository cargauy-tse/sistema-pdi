# Sistema PDI (carga.uy)

Nodo periférico simulado: **Plataforma de Interoperabilidad (PDI)**, en particular el *Servicio Básico de Información* de la DNIC, que entrega datos filiatorios de una persona a partir de su cédula. El componente central lo consulta por SOAP (R03) la primera vez que un ciudadano se autentica, para obtener sus datos y verificar que es mayor de edad.

La PDI real no es pública y no hay un WSDL definido, así que este nodo tiene un **contrato propio** ([`wsdl/ServicioBasicoInformacion.wsdl`](wsdl/ServicioBasicoInformacion.wsdl)) que respeta la idea del servicio real: consulta por número de cédula y consulta de versión.

Stack: Node.js, TypeScript, Express, SOAP (`soap`), SQLite, Sequelize.

## Instalar y correr
```
npm install
npm run seed           # opcional: carga 5 personas de ejemplo
npm run dev            # desarrollo (recarga automática)
npm run build && npm start   # producción
npm test
```

Variables de entorno:

| Variable | Por defecto | Para qué |
|---|---|---|
| `PORT` | `3000` | Puerto HTTP |
| `DB_PATH` | `./pdi.db` | Archivo SQLite (se crea al arrancar) |
| `PUBLIC_URL` | `http://localhost:3000/ServicioBasicoInformacion` | URL pública del endpoint SOAP. Va en `soap:address` del WSDL: los clientes generados desde el WSDL llaman a esa dirección, así que **tiene que estar definida al desplegar** |
| `PDI_PERSONAS` | vacío | Personas iniciales, mismo formato que en el núcleo: `cedula;nombre;apellido;aaaa-mm-dd`, varias separadas por `\|`. Se cargan (o reemplazan) en cada arranque |
| `PDI_MODO`, `PDI_RETARDO_MS` | `normal`, `5000` | Modo de falla inicial (ver más abajo) |
| `ADMIN_TOKEN` | vacío | Si está, las rutas `/admin` exigen el header `x-admin-token`. En producción (`NODE_ENV=production`) sin token las rutas `/admin` no se exponen |

## Contrato SOAP
Endpoint: `POST /ServicioBasicoInformacion` · WSDL: `GET /ServicioBasicoInformacion?wsdl` · SOAP 1.1, document/literal, namespace `http://pdi.carga.uy/dnic/sbi/v1`.

**ObtenerPersona** — entrada `NroDocumento` (cédula, con o sin puntos y guion). Salida `Persona`: `NroDocumento` (solo dígitos), `PrimerNombre`, `SegundoNombre?`, `PrimerApellido`, `SegundoApellido?`, `FechaNacimiento` (`xsd:date`), `Sexo?` (`M`/`F`). Los elementos opcionales se omiten si no hay dato.

**ObtenerVersion** — sin entrada; devuelve `Version`.

Errores: un `soap:Fault` con HTTP 500 (SOAP 1.1).

| `faultcode` | `ErrorServicio/Codigo` | Cuándo |
|---|---|---|
| `soap:Client` | `PERSONA_NO_ENCONTRADA` | La PDI no conoce esa cédula |
| `soap:Client` | `DOCUMENTO_INVALIDO` | La cédula no tiene entre 6 y 8 dígitos (no se valida el dígito verificador) |
| `soap:Server` | — | Falla interna (o falla simulada, ver abajo) |

Los `Client` son una respuesta válida del servicio (la cédula no existe), no una caída: el cliente no debe contarlos como falla de disponibilidad.

Ejemplo:
```
curl -X POST http://localhost:3000/ServicioBasicoInformacion \
  -H 'Content-Type: text/xml; charset=utf-8' \
  -d '<e:Envelope xmlns:e="http://schemas.xmlsoap.org/soap/envelope/" xmlns:v1="http://pdi.carga.uy/dnic/sbi/v1"><e:Body><v1:ObtenerPersona><v1:NroDocumento>1.234.567-2</v1:NroDocumento></v1:ObtenerPersona></e:Body></e:Envelope>'
```
Respuesta:
```xml
<ObtenerPersonaResponse xmlns="http://pdi.carga.uy/dnic/sbi/v1"><Persona><NroDocumento>12345672</NroDocumento><PrimerNombre>Juan</PrimerNombre><SegundoNombre>Pablo</SegundoNombre><PrimerApellido>Pérez</PrimerApellido><SegundoApellido>Gómez</SegundoApellido><FechaNacimiento>1985-03-14</FechaNacimiento><Sexo>M</Sexo></Persona></ObtenerPersonaResponse>
```

## Datos de personas
`npm run seed` carga cinco personas inventadas (cédulas `12345672`, `23456783`, `34567894`, `45678905` y `56789016`); la última es menor de edad, para probar el rechazo del alta en el núcleo.

Para tener tu propia cédula alcanza con poner en `PDI_PERSONAS` la misma variable que usás en el núcleo. También se pueden administrar en caliente (ver `ADMIN_TOKEN`):
```
curl -X POST http://localhost:3000/admin/personas -H 'Content-Type: application/json' \
  -d '{"nroDocumento":"52200084","primerNombre":"Ana","primerApellido":"Gil","fechaNacimiento":"2000-02-29","sexo":"F"}'
curl http://localhost:3000/admin/personas
curl -X DELETE http://localhost:3000/admin/personas/52200084
```

## Simular fallas (pruebas de resiliencia)
El núcleo no debe caerse si la PDI no responde: tiene timeouts, reintentos y corte ante fallas sostenidas. Para probarlo, el modo del nodo se cambia sin reiniciarlo:
```
curl -X PUT http://localhost:3000/admin/falla -H 'Content-Type: application/json' -d '{"modo":"colgado"}'
curl -X PUT http://localhost:3000/admin/falla -H 'Content-Type: application/json' -d '{"modo":"lento","retardoMs":8000}'
curl -X PUT http://localhost:3000/admin/falla -H 'Content-Type: application/json' -d '{"modo":"normal"}'
curl http://localhost:3000/admin/falla
```
| Modo | Efecto sobre los pedidos SOAP |
|---|---|
| `normal` | Responde bien |
| `lento` | Responde bien después de `retardoMs` |
| `error` | Responde 500 con un `soap:Fault` `Server` |
| `colgado` | Recibe el pedido y nunca contesta |

El WSDL y `/health` siguen respondiendo en cualquier modo.

## Docker
```
docker build -t sistema-pdi .
docker run -p 3000:3000 -v pdi-data:/data \
  -e PUBLIC_URL=http://localhost:3000/ServicioBasicoInformacion \
  -e PDI_PERSONAS='52200084;Ana;Gil;2000-02-29' \
  -e ADMIN_TOKEN=cambiame sistema-pdi
```
Las personas cargadas por `/admin` o `npm run seed` viven en `/data/pdi.db` (volumen). Para un PaaS gratuito (R11) alcanza con definir `PORT` si la plataforma lo pide, `PUBLIC_URL` con la URL pública y `PDI_PERSONAS`; el HTTPS (R07) lo termina la plataforma.

## Conexión con el núcleo
En el núcleo se configura con `PDI_URL` (el endpoint SOAP de arriba). Ver `.env.example` del backend.
