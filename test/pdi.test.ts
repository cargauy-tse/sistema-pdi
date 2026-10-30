import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, afterEach, before, describe, it } from "node:test";
import { createClientAsync, WSSecurity } from "soap";
import { crearNodo, type Nodo } from "../src/app";
import { cargarDesdeDefinicion } from "../src/personas";
import { Persona } from "../src/models/Persona";
import { credencialesDesdeEntorno, PASSWORD_TEXT } from "../src/soap/seguridad";

const NS = "http://pdi.carga.uy/dnic/sbi/v1";

const WSSE = "http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd";
const PASSWORD_DIGEST =
  "http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordDigest";

function sobre(cuerpo: string, encabezado = ""): string {
  return `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:v1="${NS}">${encabezado ? `<soapenv:Header>${encabezado}</soapenv:Header>` : ""}<soapenv:Body>${cuerpo}</soapenv:Body></soapenv:Envelope>`;
}

/** wsse:Security con un UsernameToken; tipo null = sin atributo Type. */
function usernameToken(usuario: string, clave: string, tipo: string | null = PASSWORD_TEXT): string {
  const type = tipo === null ? "" : ` Type="${tipo}"`;
  return `<wsse:Security xmlns:wsse="${WSSE}" soapenv:mustUnderstand="1"><wsse:UsernameToken><wsse:Username>${usuario}</wsse:Username><wsse:Password${type}>${clave}</wsse:Password></wsse:UsernameToken></wsse:Security>`;
}

describe("nodo PDI (Servicio Básico de Información)", () => {
  let nodo: Nodo;
  let base: string;

  before(async () => {
    nodo = await crearNodo({
      dbPath: ":memory:",
      personas:
        "1.234.567-2;Juan Pablo;Pérez Gómez;1985-03-14|52200084;Seba;Incerti;1999-05-05|mal formada",
    });
    await new Promise<void>((r) => nodo.server.listen(0, r));
    base = `http://localhost:${(nodo.server.address() as AddressInfo).port}`;
  });

  after(async () => {
    await nodo.cerrar();
  });

  afterEach(() => {
    nodo.control.set("normal");
  });

  async function llamar(cuerpo: string, timeoutMs = 5000) {
    return fetch(`${base}/ServicioBasicoInformacion`, {
      method: "POST",
      headers: { "Content-Type": "text/xml; charset=utf-8" },
      body: sobre(cuerpo),
      signal: AbortSignal.timeout(timeoutMs),
    });
  }

  it("publica el WSDL con las dos operaciones", async () => {
    const wsdl = await (await fetch(`${base}/ServicioBasicoInformacion?wsdl`)).text();
    assert.match(wsdl, /name="ObtenerPersona"/);
    assert.match(wsdl, /name="ObtenerVersion"/);
  });

  it("ObtenerPersona devuelve los datos con un cliente SOAP generado desde el WSDL", async () => {
    const cliente = await createClientAsync(`${base}/ServicioBasicoInformacion?wsdl`);
    // sin PUBLIC_URL el WSDL apunta a localhost:3000; aca el nodo escucha en un puerto libre
    cliente.setEndpoint(`${base}/ServicioBasicoInformacion`);
    const [res] = await cliente.ObtenerPersonaAsync({ NroDocumento: "1.234.567-2" });
    assert.equal(res.Persona.NroDocumento, "12345672");
    assert.equal(res.Persona.PrimerNombre, "Juan");
    assert.equal(res.Persona.SegundoNombre, "Pablo");
    assert.equal(res.Persona.PrimerApellido, "Pérez");
    assert.equal(res.Persona.SegundoApellido, "Gómez");
    // el cliente soap convierte xsd:date a Date
    assert.equal(new Date(res.Persona.FechaNacimiento).toISOString().slice(0, 10), "1985-03-14");
  });

  it("la cédula se busca por sus dígitos, con cualquier formato", async () => {
    for (const nro of ["12345672", " 1.234.567-2 ", "1234567-2"]) {
      const r = await llamar(`<v1:ObtenerPersona><v1:NroDocumento>${nro}</v1:NroDocumento></v1:ObtenerPersona>`);
      assert.equal(r.status, 200, nro);
    }
  });

  it("omite los elementos opcionales que no tiene la persona", async () => {
    const r = await llamar(`<v1:ObtenerPersona><v1:NroDocumento>52200084</v1:NroDocumento></v1:ObtenerPersona>`);
    const xml = await r.text();
    assert.match(xml, /<PrimerNombre>Seba<\/PrimerNombre>/);
    assert.doesNotMatch(xml, /SegundoNombre/);
    assert.doesNotMatch(xml, /Sexo/);
  });

  it("una cédula desconocida es un Fault Client PERSONA_NO_ENCONTRADA con HTTP 500", async () => {
    const r = await llamar(`<v1:ObtenerPersona><v1:NroDocumento>99999999</v1:NroDocumento></v1:ObtenerPersona>`);
    assert.equal(r.status, 500);
    const xml = await r.text();
    assert.match(xml, /<faultcode>soap:Client<\/faultcode>/);
    assert.match(xml, /<Codigo>PERSONA_NO_ENCONTRADA<\/Codigo>/);
  });

  it("una cédula con largo inválido es un Fault Client DOCUMENTO_INVALIDO", async () => {
    for (const nro of ["", "12", "123456789", "abc"]) {
      const r = await llamar(`<v1:ObtenerPersona><v1:NroDocumento>${nro}</v1:NroDocumento></v1:ObtenerPersona>`);
      assert.equal(r.status, 500, nro);
      assert.match(await r.text(), /<Codigo>DOCUMENTO_INVALIDO<\/Codigo>/, nro);
    }
  });

  it("ObtenerVersion informa la versión", async () => {
    const r = await llamar(`<v1:ObtenerVersion/>`);
    assert.equal(r.status, 200);
    assert.match(await r.text(), /<Version>1\.0\.0<\/Version>/);
  });

  describe("control de fallas", () => {
    const pedido = `<v1:ObtenerVersion/>`;

    it("error: responde 500 con un Fault Server", async () => {
      nodo.control.set("error");
      const r = await llamar(pedido);
      assert.equal(r.status, 500);
      assert.match(await r.text(), /<faultcode>soap:Server<\/faultcode>/);
    });

    it("lento: demora el pedido pero lo contesta bien", async () => {
      nodo.control.set("lento", 300);
      const t0 = Date.now();
      const r = await llamar(pedido);
      assert.equal(r.status, 200);
      assert.ok(Date.now() - t0 >= 280, "debía demorar");
    });

    it("colgado: nunca contesta (el cliente corta por timeout)", async () => {
      nodo.control.set("colgado");
      await assert.rejects(llamar(pedido, 400), (e: Error) => e.name === "TimeoutError");
    });

    it("el WSDL sigue disponible aunque el servicio esté caído", async () => {
      nodo.control.set("colgado");
      const r = await fetch(`${base}/ServicioBasicoInformacion?wsdl`, { signal: AbortSignal.timeout(2000) });
      assert.equal(r.status, 200);
    });

    it("PUT /admin/falla cambia el modo y rechaza valores inválidos", async () => {
      let r = await fetch(`${base}/admin/falla`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modo: "lento", retardoMs: 50 }),
      });
      assert.equal(r.status, 200);
      assert.deepEqual(await r.json(), { modo: "lento", retardoMs: 50 });
      r = await fetch(`${base}/admin/falla`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modo: "explotar" }),
      });
      assert.equal(r.status, 400);
      r = await fetch(`${base}/admin/falla`);
      assert.equal(((await r.json()) as { modo: string }).modo, "lento");
    });
  });

  describe("personas", () => {
    it("POST /admin/personas agrega una persona que luego se consulta por SOAP", async () => {
      const r = await fetch(`${base}/admin/personas`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nroDocumento: "3.456.789-1",
          primerNombre: "Ana",
          primerApellido: "Gil",
          fechaNacimiento: "2000-02-29",
          sexo: "F",
        }),
      });
      assert.equal(r.status, 201);
      const s = await llamar(`<v1:ObtenerPersona><v1:NroDocumento>34567891</v1:NroDocumento></v1:ObtenerPersona>`);
      assert.match(await s.text(), /<Sexo>F<\/Sexo>/);
    });

    it("rechaza datos inválidos", async () => {
      const malos = [
        { nroDocumento: "12", primerNombre: "A", primerApellido: "B", fechaNacimiento: "2000-01-01" },
        { nroDocumento: "12345678", primerNombre: "", primerApellido: "B", fechaNacimiento: "2000-01-01" },
        { nroDocumento: "12345678", primerNombre: "A", primerApellido: "B", fechaNacimiento: "2001-02-30" },
        { nroDocumento: "12345678", primerNombre: "A", primerApellido: "B", fechaNacimiento: "2000-01-01", sexo: "X" },
      ];
      for (const m of malos) {
        const r = await fetch(`${base}/admin/personas`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(m),
        });
        assert.equal(r.status, 400, JSON.stringify(m));
      }
    });

    it("la definición PDI_PERSONAS ignora las entradas inválidas y reemplaza las repetidas", async () => {
      const n = await cargarDesdeDefinicion("45678903;Lucía;Martínez;1995-01-30|x;y;z|45678903;Lucía Inés;Martínez;1995-01-30|11111111;A;B;1995-13-01");
      assert.equal(n, 2);
      const p = await Persona.findByPk("45678903");
      assert.equal(p?.segundoNombre, "Inés");
      assert.equal(await Persona.findByPk("11111111"), null);
    });
  });

  it("/health responde ok", async () => {
    const r = await fetch(`${base}/health`);
    assert.deepEqual(await r.json(), { estado: "ok" });
  });
});

describe("configuración del nodo", () => {
  it("PUBLIC_URL se refleja en soap:address del WSDL", async () => {
    const nodo = await crearNodo({
      dbPath: ":memory:",
      publicUrl: "https://pdi.ejemplo.uy/ServicioBasicoInformacion",
    });
    await new Promise<void>((r) => nodo.server.listen(0, r));
    const port = (nodo.server.address() as AddressInfo).port;
    const wsdl = await (await fetch(`http://localhost:${port}/ServicioBasicoInformacion?wsdl`)).text();
    assert.match(wsdl, /soap:address location="https:\/\/pdi\.ejemplo\.uy\/ServicioBasicoInformacion"/);
    await nodo.cerrar();
  });

  it("con ADMIN_TOKEN las rutas de apoyo exigen el header x-admin-token", async () => {
    process.env.ADMIN_TOKEN = "secreto";
    const nodo = await crearNodo({ dbPath: ":memory:" });
    try {
      await new Promise<void>((r) => nodo.server.listen(0, r));
      const port = (nodo.server.address() as AddressInfo).port;
      let r = await fetch(`http://localhost:${port}/admin/falla`);
      assert.equal(r.status, 401);
      r = await fetch(`http://localhost:${port}/admin/falla`, { headers: { "x-admin-token": "secreto" } });
      assert.equal(r.status, 200);
    } finally {
      delete process.env.ADMIN_TOKEN;
      await nodo.cerrar();
    }
  });

  it("en producción sin ADMIN_TOKEN no se exponen las rutas de apoyo", async () => {
    process.env.NODE_ENV = "production";
    const nodo = await crearNodo({ dbPath: ":memory:" });
    try {
      await new Promise<void>((r) => nodo.server.listen(0, r));
      const port = (nodo.server.address() as AddressInfo).port;
      const r = await fetch(`http://localhost:${port}/admin/personas`);
      assert.equal(r.status, 404);
    } finally {
      process.env.NODE_ENV = "test";
      await nodo.cerrar();
    }
  });
});

describe("WS-Security (UsernameToken con PasswordText)", () => {
  let nodo: Nodo;
  let base: string;
  const credenciales = { usuario: "cargauy", clave: "s3cr&to <x>" };
  const obtener = `<v1:ObtenerPersona><v1:NroDocumento>12345672</v1:NroDocumento></v1:ObtenerPersona>`;

  before(async () => {
    nodo = await crearNodo({ dbPath: ":memory:", personas: "1.234.567-2;Juan;Pérez;1985-03-14", credenciales });
    await new Promise<void>((r) => nodo.server.listen(0, r));
    base = `http://localhost:${(nodo.server.address() as AddressInfo).port}`;
  });

  after(async () => {
    await nodo.cerrar();
  });

  async function llamar(cuerpo: string, encabezado = "") {
    return fetch(`${base}/ServicioBasicoInformacion`, {
      method: "POST",
      headers: { "Content-Type": "text/xml; charset=utf-8" },
      body: sobre(cuerpo, encabezado),
    });
  }

  const escapada = "s3cr&amp;to &lt;x&gt;";

  it("con las credenciales correctas responde normalmente", async () => {
    const r = await llamar(obtener, usernameToken("cargauy", escapada));
    assert.equal(r.status, 200);
    assert.match(await r.text(), /<PrimerNombre>Juan<\/PrimerNombre>/);
  });

  it("sin atributo Type se toma como PasswordText", async () => {
    const r = await llamar(obtener, usernameToken("cargauy", escapada, null));
    assert.equal(r.status, 200);
  });

  it("protege también ObtenerVersion", async () => {
    assert.equal((await llamar(`<v1:ObtenerVersion/>`)).status, 500);
    assert.equal((await llamar(`<v1:ObtenerVersion/>`, usernameToken("cargauy", escapada))).status, 200);
  });

  const rechazos: [string, string][] = [
    ["sin encabezado", ""],
    ["sin UsernameToken", `<wsse:Security xmlns:wsse="${WSSE}"/>`],
    ["clave incorrecta", usernameToken("cargauy", "otra")],
    ["usuario incorrecto", usernameToken("otro", escapada)],
    ["clave vacía", usernameToken("cargauy", "")],
    ["PasswordDigest (no soportado)", usernameToken("cargauy", escapada, PASSWORD_DIGEST)],
  ];
  for (const [caso, encabezado] of rechazos) {
    it(`rechaza con Fault Client NO_AUTORIZADO: ${caso}`, async () => {
      const r = await llamar(obtener, encabezado);
      assert.equal(r.status, 500);
      const xml = await r.text();
      assert.match(xml, /<faultcode>soap:Client<\/faultcode>/);
      assert.match(xml, /<Codigo>NO_AUTORIZADO<\/Codigo>/);
      assert.doesNotMatch(xml, /Juan/);
    });
  }

  it("un cliente SOAP estándar con WSSecurity PasswordText interopera", async () => {
    const cliente = await createClientAsync(`${base}/ServicioBasicoInformacion?wsdl`);
    cliente.setEndpoint(`${base}/ServicioBasicoInformacion`);
    cliente.setSecurity(new WSSecurity(credenciales.usuario, credenciales.clave, { passwordType: "PasswordText" }));
    const [res] = await cliente.ObtenerPersonaAsync({ NroDocumento: "12345672" });
    assert.equal(res.Persona.PrimerNombre, "Juan");
  });

  it("el WSDL y /health siguen abiertos", async () => {
    assert.equal((await fetch(`${base}/ServicioBasicoInformacion?wsdl`)).status, 200);
    assert.equal((await fetch(`${base}/health`)).status, 200);
  });
});

describe("credenciales desde el entorno", () => {
  it("lee usuario y clave (la clave sin recortar)", () => {
    assert.deepEqual(credencialesDesdeEntorno({ PDI_WSS_USUARIO: " cargauy ", PDI_WSS_CLAVE: " x " }), {
      usuario: "cargauy",
      clave: " x ",
    });
  });

  it("sin ninguna en desarrollo no exige autenticación", () => {
    assert.equal(credencialesDesdeEntorno({}), null);
  });

  it("falla si falta una de las dos", () => {
    assert.throws(() => credencialesDesdeEntorno({ PDI_WSS_USUARIO: "cargauy" }), /van juntas/);
    assert.throws(() => credencialesDesdeEntorno({ PDI_WSS_CLAVE: "x" }), /van juntas/);
  });

  it("en producción sin credenciales no arranca", () => {
    assert.throws(() => credencialesDesdeEntorno({ NODE_ENV: "production" }), /producción/);
  });
});
