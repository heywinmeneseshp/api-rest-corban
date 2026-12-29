import { google } from 'googleapis';
import { Readable } from 'node:stream';
import path from 'node:path';
import { logger } from '../../utils/logger.js';

// Mismo patrón que api-rest-banarica (services/googleDrive/cargueFotos.js):
// cuenta de servicio con las credenciales completas en una sola variable de
// entorno (JSON como string), scope 'drive.file'. La carpeta destino tiene
// que ser una unidad compartida (Shared Drive) con la cuenta de servicio
// como Administrador de contenido — las cuentas de servicio no tienen cuota
// propia en "Mi unidad".
let drive = null;

// El JSON de la cuenta de servicio llega a veces con saltos de línea REALES
// dentro de `private_key` (dotenv expande los \n escritos entre comillas
// dobles, y algunos paneles de despliegue hacen lo mismo) — JSON.parse lo
// rechaza con "Bad control character". Se reintenta escapando los
// caracteres de control que estén DENTRO de un string; fuera de los strings
// (espacios entre tokens) se dejan tal cual.
const ESCAPES_DE_CONTROL = { '\n': '\\n', '\r': '\\r', '\t': '\\t' };

const parsearJsonTolerante = (texto) => {
  try {
    return JSON.parse(texto);
  } catch (errorOriginal) {
    let reparado = '';
    let dentroDeString = false;
    let escapado = false;
    for (const ch of texto) {
      if (dentroDeString) {
        if (escapado) {
          escapado = false;
          reparado += ch;
        } else if (ch === '\\') {
          escapado = true;
          reparado += ch;
        } else if (ch === '"') {
          dentroDeString = false;
          reparado += ch;
        } else {
          reparado += ESCAPES_DE_CONTROL[ch] ?? ch;
        }
      } else {
        if (ch === '"') dentroDeString = true;
        reparado += ch;
      }
    }
    try {
      return JSON.parse(reparado);
    } catch {
      throw errorOriginal;
    }
  }
};

const getDrive = () => {
  if (drive) return drive;

  // Se aceptan dos formatos (en este orden):
  // 1. GOOGLE_DRIVE_CREDENTIALS_B64: el JSON de la cuenta de servicio en
  //    base64 de una sola línea — es la forma recomendada en producción
  //    porque nunca rompe el parseo YAML/env del docker-compose ni los
  //    paneles de despliegue (sin `{`, `:`, comillas ni saltos de línea).
  // 2. GOOGLE_DRIVE_CREDENTIALS: el JSON crudo como string de una sola
  //    línea (con `\n` escapados dentro de private_key, no saltos reales).
  const rawB64 = (process.env.GOOGLE_DRIVE_CREDENTIALS_B64 || '').trim();
  const rawJson = (process.env.GOOGLE_DRIVE_CREDENTIALS || '').trim();

  if (!rawB64 && !rawJson) {
    throw new Error('Falta GOOGLE_DRIVE_CREDENTIALS en el entorno');
  }

  let creds;
  try {
    const jsonText = rawB64
      ? Buffer.from(rawB64, 'base64').toString('utf8')
      : rawJson;
    creds = parsearJsonTolerante(jsonText);
  } catch (error) {
    throw new Error(`Error al parsear GOOGLE_DRIVE_CREDENTIALS: ${error.message}`);
  }

  const auth = new google.auth.GoogleAuth({
    credentials: creds,
    scopes: ['https://www.googleapis.com/auth/drive.file'],
  });

  drive = google.drive({ version: 'v3', auth });
  return drive;
};

const SHARED_DRIVE_OPTIONS = {
  supportsAllDrives: true,
  includeItemsFromAllDrives: true,
};

const normalizarTexto = (value) =>
  String(value || '')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');

const normalizarErrorGoogleDrive = (error) => {
  const message = error?.message || '';
  if (message.includes('Service Accounts do not have storage quota')) {
    return new Error(
      'La carpeta configurada debe estar dentro de una unidad compartida de Google Drive y la cuenta de servicio debe tener permiso de Administrador de contenido.',
    );
  }
  return error;
};

// Jerarquía de carpetas dentro de GOOGLE_DRIVE_FOLDER (la carpeta raíz,
// compartida entre todos los módulos que suben evidencias):
//   GOOGLE_DRIVE_FOLDER / <carpeta del módulo> / <subcarpeta por evidencia> / archivos
// Cada módulo que suba evidencias agrega su propia entrada a MODULOS_ID
// (cacheada en memoria tras la primera búsqueda/creación, igual que la
// conexión a `drive`).
const MODULOS_ID = {};

async function obtenerOCrearCarpeta(nombre, carpetaPadreId) {
  const drive = getDrive();
  const nombreEscapado = nombre.replace(/'/g, "\\'");
  const query = `name='${nombreEscapado}' and '${carpetaPadreId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`;
  const busqueda = await drive.files.list({ q: query, fields: 'files(id)', ...SHARED_DRIVE_OPTIONS });

  if (busqueda.data.files.length > 0) return busqueda.data.files[0].id;

  const nuevaCarpeta = await drive.files.create({
    resource: { name: nombre, mimeType: 'application/vnd.google-apps.folder', parents: [carpetaPadreId] },
    fields: 'id',
    supportsAllDrives: true,
  });
  return nuevaCarpeta.data.id;
}

// Resuelve (y cachea) el id de la carpeta de un módulo dentro de la raíz
// GOOGLE_DRIVE_FOLDER, creándola la primera vez que se necesita.
async function obtenerCarpetaModulo(nombreModulo) {
  if (MODULOS_ID[nombreModulo]) return MODULOS_ID[nombreModulo];

  const carpetaRaizId = process.env.GOOGLE_DRIVE_FOLDER;
  if (!carpetaRaizId) throw new Error('Falta GOOGLE_DRIVE_FOLDER en el entorno');

  const id = await obtenerOCrearCarpeta(nombreModulo, carpetaRaizId);
  MODULOS_ID[nombreModulo] = id;
  return id;
}

const MODULO_LABORES = 'Evaluacion_Labores';

// Sube las fotos de UNA visita de Evaluación de Labores. Jerarquía en Drive:
// GOOGLE_DRIVE_FOLDER / Evaluacion_Labores / {semana}_{finca}_{fecha}_VisitaSanidadVegetal / archivos
// La subcarpeta se reutiliza si ya existe (ej. si se suben fotos en más de
// un envío para la misma visita); el nombre identifica la evidencia por
// semana, finca, fecha y el formato de origen (mismo criterio pedido para
// que cualquier carpeta/archivo se identifique por sí solo sin tener que
// abrirlo).
export async function cargarFotosLaborCultural({ fincaNombre, semanaCodigo, fecha }, archivos) {
  if (!archivos?.length) throw new Error('No hay fotos para subir');

  const drive = getDrive();
  const identificador = [
    normalizarTexto(semanaCodigo) || 'sin_semana',
    normalizarTexto(fincaNombre) || 'sin_finca',
    fecha || 'sin_fecha',
    'VisitaSanidadVegetal',
  ].join('_');

  try {
    const carpetaModuloId = await obtenerCarpetaModulo(MODULO_LABORES);
    const subcarpetaId = await obtenerOCrearCarpeta(identificador, carpetaModuloId);

    const fotosSubidas = [];
    let contador = 1;
    for (const foto of archivos) {
      if (!foto.buffer?.length) continue;

      const extension = path.extname(foto.originalname || '').toLowerCase() || '.jpg';
      const nombreArchivo = `${identificador}_${contador}${extension}`;

      const archivoSubido = await drive.files.create({
        resource: { name: nombreArchivo, parents: [subcarpetaId] },
        media: { mimeType: foto.mimetype || 'image/jpeg', body: Readable.from(foto.buffer) },
        fields: 'id, webViewLink',
        supportsAllDrives: true,
      });

      fotosSubidas.push({
        idDrive: archivoSubido.data.id,
        urlDrive: archivoSubido.data.webViewLink,
        nombreOriginal: foto.originalname,
        nombreDrive: nombreArchivo,
      });
      contador += 1;
    }

    // Antes esto devolvía éxito con `fotos: []` si ningún archivo recibido
    // tenía contenido (ej. el picker de la app móvil mandó una referencia a
    // un archivo local que ya no existía) — el cliente lo tomaba como
    // subida exitosa y borraba el pendiente sin haber subido nada. Ahora se
    // lanza un error real para que quede visible y reintentable.
    if (fotosSubidas.length === 0) {
      throw new Error('Ninguna de las fotos recibidas tenía contenido válido');
    }

    return { carpetaId: subcarpetaId, carpetaUrl: `https://drive.google.com/drive/folders/${subcarpetaId}`, fotos: fotosSubidas };
  } catch (error) {
    logger.error('Error al subir fotos de labor cultural a Google Drive', { message: error.message });
    throw normalizarErrorGoogleDrive(error);
  }
}

const MODULO_MEZCLAS = 'Pruebas_Mezcla';

// Sube las fotos de evidencia de UNA prueba de mezcla (Inventarios →
// Mezclas — ver mezcla.service.js). Jerarquía en Drive:
// GOOGLE_DRIVE_FOLDER / Pruebas_Mezcla / {documento}_{nombreMezcla} / archivos
// Mismo criterio que cargarFotosLaborCultural: la subcarpeta se reutiliza
// si ya existe (varias tandas de fotos para la misma prueba).
export async function cargarFotosMezclaPrueba({ documento, mezclaNombre }, archivos) {
  if (!archivos?.length) throw new Error('No hay fotos para subir');

  const drive = getDrive();
  const identificador = [normalizarTexto(documento) || 'sin_documento', normalizarTexto(mezclaNombre) || 'sin_nombre'].join('_');

  try {
    const carpetaModuloId = await obtenerCarpetaModulo(MODULO_MEZCLAS);
    const subcarpetaId = await obtenerOCrearCarpeta(identificador, carpetaModuloId);

    const fotosSubidas = [];
    let contador = 1;
    for (const foto of archivos) {
      if (!foto.buffer?.length) continue;

      const extension = path.extname(foto.originalname || '').toLowerCase() || '.jpg';
      const nombreArchivo = `${identificador}_${contador}${extension}`;

      const archivoSubido = await drive.files.create({
        resource: { name: nombreArchivo, parents: [subcarpetaId] },
        media: { mimeType: foto.mimetype || 'image/jpeg', body: Readable.from(foto.buffer) },
        fields: 'id, webViewLink',
        supportsAllDrives: true,
      });

      fotosSubidas.push({
        idDrive: archivoSubido.data.id,
        urlDrive: archivoSubido.data.webViewLink,
        nombreOriginal: foto.originalname,
        nombreDrive: nombreArchivo,
      });
      contador += 1;
    }

    if (fotosSubidas.length === 0) {
      throw new Error('Ninguna de las fotos recibidas tenía contenido válido');
    }

    return { carpetaId: subcarpetaId, carpetaUrl: `https://drive.google.com/drive/folders/${subcarpetaId}`, fotos: fotosSubidas };
  } catch (error) {
    logger.error('Error al subir fotos de prueba de mezcla a Google Drive', { message: error.message });
    throw normalizarErrorGoogleDrive(error);
  }
}

const MODULO_SELLOS = 'Sellos_Aspersion';

// Foto del sello de la mezcla de una aspersión con dron (al sellar o al verificar). Jerarquía en Drive:
// GOOGLE_DRIVE_FOLDER / Sellos_Aspersion / {aspersion} / {aspersion}_{tipo}_{fecha}_{id}.ext
export async function cargarFotoSelloAspersion({ aspersionNumero, tipo }, archivo) {
  if (!archivo?.buffer?.length) throw new Error('La foto del sello no tiene contenido');
  const drive = getDrive();
  const identificador = normalizarTexto(aspersionNumero) || 'sin_aspersion';
  try {
    const carpetaModuloId = await obtenerCarpetaModulo(MODULO_SELLOS);
    const subcarpetaId = await obtenerOCrearCarpeta(identificador, carpetaModuloId);
    const extension = path.extname(archivo.originalname || '').toLowerCase() || '.jpg';
    const fecha = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const nombreArchivo = `${identificador}_${normalizarTexto(tipo) || 'sello'}_${fecha}_${Date.now().toString(36)}${extension}`;
    const creado = await drive.files.create({
      resource: { name: nombreArchivo, parents: [subcarpetaId] },
      media: { mimeType: archivo.mimetype || 'image/jpeg', body: Readable.from(archivo.buffer) },
      fields: 'id, webViewLink',
      supportsAllDrives: true,
    });
    return { idDrive: creado.data.id, urlDrive: creado.data.webViewLink, nombreDrive: nombreArchivo };
  } catch (error) {
    logger.error('Error al subir la foto del sello a Google Drive', { message: error.message });
    throw normalizarErrorGoogleDrive(error);
  }
}

const MODULO_PRECINTOS = 'Precintos_Almacen';

// Foto (o copia de la firma) de un cierre/apertura con precinto. Jerarquía en Drive: Precintos_Almacen / <almacén> / archivo.
export async function cargarArchivoPrecinto({ almacenNombre, tipo }, archivo) {
  if (!archivo?.buffer?.length) throw new Error('La foto del precinto no tiene contenido');
  const drive = getDrive();
  const identificador = normalizarTexto(almacenNombre) || 'sin_almacen';
  try {
    const carpetaModuloId = await obtenerCarpetaModulo(MODULO_PRECINTOS);
    const subcarpetaId = await obtenerOCrearCarpeta(identificador, carpetaModuloId);
    const extension = path.extname(archivo.originalname || '').toLowerCase() || '.jpg';
    const fecha = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const nombreArchivo = `${identificador}_${normalizarTexto(tipo) || 'precinto'}_${fecha}_${Date.now().toString(36)}${extension}`;
    const creado = await drive.files.create({
      resource: { name: nombreArchivo, parents: [subcarpetaId] },
      media: { mimeType: archivo.mimetype || 'image/jpeg', body: Readable.from(archivo.buffer) },
      fields: 'id',
      supportsAllDrives: true,
    });
    return { idDrive: creado.data.id };
  } catch (error) {
    logger.error('Error al subir el archivo del precinto a Google Drive', { message: error.message });
    throw normalizarErrorGoogleDrive(error);
  }
}

const MODULO_MANTENIMIENTO = 'Mantenimiento_Equipos';

// Sube fotos, cartas o informes de UNA orden de mantenimiento. Jerarquía en Drive:
// GOOGLE_DRIVE_FOLDER / Mantenimiento_Equipos / {equipo}_{orden} / archivos
export async function cargarAdjuntosMantenimiento({ equipoCodigo, ordenNumero }, archivos) {
  if (!archivos?.length) throw new Error('No hay archivos para subir');

  const drive = getDrive();
  const identificador = [normalizarTexto(equipoCodigo) || 'sin_equipo', normalizarTexto(ordenNumero) || 'sin_orden'].join('_');

  try {
    const carpetaModuloId = await obtenerCarpetaModulo(MODULO_MANTENIMIENTO);
    const subcarpetaId = await obtenerOCrearCarpeta(identificador, carpetaModuloId);

    const subidos = [];
    const sello = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    let contador = 1;
    for (const archivo of archivos) {
      if (!archivo.buffer?.length) continue;
      const extension = path.extname(archivo.originalname || '').toLowerCase() || '.jpg';
      const nombreArchivo = `${identificador}_${sello}_${Date.now().toString(36)}${contador}${extension}`;
      const creado = await drive.files.create({
        resource: { name: nombreArchivo, parents: [subcarpetaId] },
        media: { mimeType: archivo.mimetype || 'application/octet-stream', body: Readable.from(archivo.buffer) },
        fields: 'id, webViewLink',
        supportsAllDrives: true,
      });
      subidos.push({ idDrive: creado.data.id, urlDrive: creado.data.webViewLink, nombreOriginal: archivo.originalname, nombreDrive: nombreArchivo, mime: archivo.mimetype });
      contador += 1;
    }
    if (subidos.length === 0) throw new Error('Ninguno de los archivos recibidos tenía contenido válido');
    return { carpetaId: subcarpetaId, carpetaUrl: `https://drive.google.com/drive/folders/${subcarpetaId}`, archivos: subidos };
  } catch (error) {
    logger.error('Error al subir adjuntos de mantenimiento a Google Drive', { message: error.message });
    throw normalizarErrorGoogleDrive(error);
  }
}

// Archivos de Certificaciones y auditorías. Jerarquía: GOOGLE_DRIVE_FOLDER / Certificaciones / {subcarpeta} / ...
export async function cargarArchivosCertificacion({ subcarpeta }, archivos) {
  if (!archivos?.length) throw new Error('No hay archivos para subir');
  const drive = getDrive();
  const identificador = normalizarTexto(subcarpeta) || 'general';
  try {
    const carpetaModuloId = await obtenerCarpetaModulo('Certificaciones');
    const subcarpetaId = await obtenerOCrearCarpeta(identificador, carpetaModuloId);
    const subidos = [];
    const sello = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    let contador = 1;
    for (const archivo of archivos) {
      if (!archivo.buffer?.length) continue;
      const extension = path.extname(archivo.originalname || '').toLowerCase() || '.pdf';
      const nombreArchivo = `${identificador}_${sello}_${Date.now().toString(36)}${contador}${extension}`;
      const creado = await drive.files.create({
        resource: { name: nombreArchivo, parents: [subcarpetaId] },
        media: { mimeType: archivo.mimetype || 'application/octet-stream', body: Readable.from(archivo.buffer) },
        fields: 'id, webViewLink',
        supportsAllDrives: true,
      });
      subidos.push({ idDrive: creado.data.id, urlDrive: creado.data.webViewLink, nombreOriginal: archivo.originalname, mime: archivo.mimetype });
      contador += 1;
    }
    if (subidos.length === 0) throw new Error('Ninguno de los archivos recibidos tenía contenido válido');
    return { archivos: subidos };
  } catch (error) {
    logger.error('Error al subir archivos de certificaciones a Google Drive', { message: error.message });
    throw normalizarErrorGoogleDrive(error);
  }
}

const MODULO_CAJA_MENOR = 'Caja_Menor';

// Soportes (fotos o PDF de facturas) de un gasto de caja menor. Jerarquía: GOOGLE_DRIVE_FOLDER / Caja_Menor / {caja} / {caja}_{fecha}_{n}.ext
export async function cargarSoportesCajaMenor({ cajaNombre, fecha }, archivos) {
  if (!archivos?.length) throw new Error('No hay archivos para subir');
  const drive = getDrive();
  const identificador = normalizarTexto(cajaNombre) || 'caja_menor';
  try {
    const carpetaModuloId = await obtenerCarpetaModulo(MODULO_CAJA_MENOR);
    const subcarpetaId = await obtenerOCrearCarpeta(identificador, carpetaModuloId);
    const subidos = [];
    const sello = String(fecha || new Date().toISOString().slice(0, 10)).replace(/-/g, '');
    let contador = 1;
    for (const archivo of archivos) {
      if (!archivo.buffer?.length) continue;
      const extension = path.extname(archivo.originalname || '').toLowerCase() || '.jpg';
      const nombreArchivo = `${identificador}_${sello}_${Date.now().toString(36)}${contador}${extension}`;
      const creado = await drive.files.create({
        resource: { name: nombreArchivo, parents: [subcarpetaId] },
        media: { mimeType: archivo.mimetype || 'application/octet-stream', body: Readable.from(archivo.buffer) },
        fields: 'id, webViewLink',
        supportsAllDrives: true,
      });
      subidos.push({ idDrive: creado.data.id, urlDrive: creado.data.webViewLink, nombreOriginal: archivo.originalname, mime: archivo.mimetype });
      contador += 1;
    }
    if (subidos.length === 0) throw new Error('Ninguno de los archivos recibidos tenía contenido válido');
    return { archivos: subidos };
  } catch (error) {
    logger.error('Error al subir soportes de caja menor a Google Drive', { message: error.message });
    throw normalizarErrorGoogleDrive(error);
  }
}

// El nombre del archivo llega en latin1 (así lo entrega multer): se pasa a UTF-8 para no dañar tildes y eñes.
const nombreArchivo = (original) => {
  const texto = String(original || '');
  if (/[^\u0000-\u00ff]/.test(texto)) return texto;
  const utf8 = Buffer.from(texto, 'latin1').toString('utf8');
  return utf8.includes('\ufffd') ? texto : utf8;
};

const MODULO_PQR = 'PQR';

// Soportes de una PQR. Jerarquía: GOOGLE_DRIVE_FOLDER / PQR / PQR_{numero} / pqr{numero}_{n}.ext
export async function cargarSoportesPqr({ numero }, archivos) {
  if (!archivos?.length) throw new Error('No hay archivos para subir');
  const drive = getDrive();
  try {
    const carpetaModuloId = await obtenerCarpetaModulo(MODULO_PQR);
    const subcarpetaId = await obtenerOCrearCarpeta(`PQR_${numero}`, carpetaModuloId);
    const subidos = [];
    let contador = 1;
    for (const archivo of archivos) {
      if (!archivo.buffer?.length) continue;
      const extension = path.extname(archivo.originalname || '').toLowerCase() || '.bin';
      const creado = await drive.files.create({
        resource: { name: `pqr${numero}_${Date.now().toString(36)}${contador}${extension}`, parents: [subcarpetaId] },
        media: { mimeType: archivo.mimetype || 'application/octet-stream', body: Readable.from(archivo.buffer) },
        fields: 'id, webViewLink',
        supportsAllDrives: true,
      });
      subidos.push({ idDrive: creado.data.id, urlDrive: creado.data.webViewLink, nombreOriginal: nombreArchivo(archivo.originalname), mime: archivo.mimetype });
      contador += 1;
    }
    if (subidos.length === 0) throw new Error('Ninguno de los archivos recibidos tenía contenido válido');
    return { archivos: subidos };
  } catch (error) {
    logger.error('Error al subir soportes de PQR a Google Drive', { message: error.message });
    throw normalizarErrorGoogleDrive(error);
  }
}

// Evidencias de un incidente. Jerarquía: GOOGLE_DRIVE_FOLDER / Incidentes / Incidente_{numero} / incidente{numero}_{n}.ext
export async function cargarArchivosIncidente({ numero }, archivos) {
  try {
    const drive = getDrive();
    const carpetaId = await obtenerOCrearCarpeta(`Incidente_${numero}`, await obtenerCarpetaModulo('Incidentes'));
    const subidos = [];
    for (const archivo of archivos) {
      if (!archivo.buffer?.length) continue;
      const extension = path.extname(archivo.originalname || '').toLowerCase() || '.bin';
      const creado = await drive.files.create({
        resource: { name: `incidente${numero}_${Date.now().toString(36)}${subidos.length + 1}${extension}`, parents: [carpetaId] },
        media: { mimeType: archivo.mimetype || 'application/octet-stream', body: Readable.from(archivo.buffer) },
        fields: 'id, webViewLink',
        supportsAllDrives: true,
      });
      subidos.push({ idDrive: creado.data.id, urlDrive: creado.data.webViewLink, nombreOriginal: nombreArchivo(archivo.originalname), mime: archivo.mimetype });
    }
    if (subidos.length === 0) throw new Error('Ninguno de los archivos recibidos tenía contenido válido');
    return { archivos: subidos };
  } catch (error) {
    logger.error('Error al subir archivos de un incidente a Google Drive', { message: error.message });
    throw normalizarErrorGoogleDrive(error);
  }
}

// Soportes de una novedad de asistencia. Jerarquía: GOOGLE_DRIVE_FOLDER / Asistencia_Novedades / {documento}_{nombre} / {tipo}_{fecha}_{n}.ext
export async function cargarSoportesNovedad({ carpeta, prefijo }, archivos) {
  try {
    const drive = getDrive();
    const carpetaId = await obtenerOCrearCarpeta(normalizarTexto(carpeta) || 'sin_colaborador', await obtenerCarpetaModulo('Asistencia_Novedades'));
    const subidos = [];
    for (const archivo of archivos) {
      if (!archivo.buffer?.length) continue;
      const extension = path.extname(archivo.originalname || '').toLowerCase() || '.bin';
      const creado = await drive.files.create({
        resource: { name: `${normalizarTexto(prefijo) || 'soporte'}_${Date.now().toString(36)}${subidos.length + 1}${extension}`, parents: [carpetaId] },
        media: { mimeType: archivo.mimetype || 'application/octet-stream', body: Readable.from(archivo.buffer) },
        fields: 'id',
        supportsAllDrives: true,
      });
      subidos.push({ idDrive: creado.data.id, nombreOriginal: nombreArchivo(archivo.originalname), mime: archivo.mimetype });
    }
    if (subidos.length === 0) throw new Error('Ninguno de los archivos recibidos tenía contenido válido');
    return { archivos: subidos };
  } catch (error) {
    logger.error('Error al subir soportes de una novedad a Google Drive', { message: error.message });
    throw normalizarErrorGoogleDrive(error);
  }
}

const MODULO_FIRMAS = 'Firmas_Usuarios';

// Sube la firma (PNG) de un usuario. Jerarquía en Drive: GOOGLE_DRIVE_FOLDER / Firmas_Usuarios / firma_{usuario}_{fecha}.png
// (un archivo por versión; quien llama borra la anterior al reemplazarla).
export async function cargarFirmaUsuario({ usuario }, archivo) {
  if (!archivo?.buffer?.length) throw new Error('La imagen de la firma está vacía');
  const drive = getDrive();
  const marca = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
  const nombreArchivo = `firma_${normalizarTexto(usuario) || 'usuario'}_${marca}.png`;
  try {
    const carpetaId = await obtenerCarpetaModulo(MODULO_FIRMAS);
    const subido = await drive.files.create({
      resource: { name: nombreArchivo, parents: [carpetaId] },
      media: { mimeType: 'image/png', body: Readable.from(archivo.buffer) },
      fields: 'id',
      supportsAllDrives: true,
    });
    return { idDrive: subido.data.id, nombreDrive: nombreArchivo };
  } catch (error) {
    logger.error('Error al subir la firma de usuario a Google Drive', { message: error.message });
    throw normalizarErrorGoogleDrive(error);
  }
}

export async function eliminarFotoDeDrive(fileId) {
  try {
    await getDrive().files.delete({ fileId, supportsAllDrives: true });
    return true;
  } catch (error) {
    logger.error(`Error al eliminar archivo ${fileId} de Google Drive`, { message: error.message });
    return false;
  }
}

// Descarga el contenido de un archivo (foto) de Drive para mostrarlo en el
// panel/PDF — un <img> no puede mandar el Authorization Bearer del panel, así
// que el frontend pide esto vía fetch autenticado y arma un blob local en
// vez de apuntar directo a Drive (que además exige que el archivo sea
// público, algo que no queremos en una unidad compartida privada).
export async function descargarArchivoDeDrive(fileId) {
  const drive = getDrive();
  const metadata = await drive.files.get({
    fileId,
    fields: 'mimeType, name',
    supportsAllDrives: true,
  });
  const contenido = await drive.files.get(
    { fileId, alt: 'media', supportsAllDrives: true },
    { responseType: 'stream' },
  );
  return { stream: contenido.data, mimeType: metadata.data.mimeType, nombre: metadata.data.name };
}

// ─── Copias de seguridad de la base de datos ───
// GOOGLE_DRIVE_FOLDER / Respaldos_Base_Datos / respaldo_corbana_AAAA-MM-DD.sql.gz
const MODULO_RESPALDOS = 'Respaldos_Base_Datos';

export async function listarRespaldos() {
  const drive = getDrive();
  const carpetaId = await obtenerCarpetaModulo(MODULO_RESPALDOS);
  const archivos = [];
  let pageToken;
  do {
    const r = await drive.files.list({
      q: `'${carpetaId}' in parents and trashed=false`,
      fields: 'nextPageToken, files(id, name, size, createdTime)',
      pageSize: 200,
      pageToken,
      ...SHARED_DRIVE_OPTIONS,
    });
    archivos.push(...(r.data.files || []));
    pageToken = r.data.nextPageToken;
  } while (pageToken);
  return archivos;
}

// `stream`: el contenido (ya comprimido). Devuelve el id del archivo en Drive.
export async function subirRespaldo(nombre, stream) {
  const drive = getDrive();
  try {
    const carpetaId = await obtenerCarpetaModulo(MODULO_RESPALDOS);
    const subido = await drive.files.create({
      resource: { name: nombre, parents: [carpetaId] },
      media: { mimeType: 'application/gzip', body: stream },
      fields: 'id, size',
      supportsAllDrives: true,
    });
    return subido.data;
  } catch (error) {
    throw normalizarErrorGoogleDrive(error);
  }
}

export default { cargarFotoSelloAspersion, cargarFotosLaborCultural, cargarFotosMezclaPrueba, cargarAdjuntosMantenimiento, cargarFirmaUsuario, eliminarFotoDeDrive, descargarArchivoDeDrive, listarRespaldos, subirRespaldo };
