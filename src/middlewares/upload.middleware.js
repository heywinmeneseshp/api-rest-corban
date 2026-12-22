import multer from 'multer';

const ALLOWED_MIME = [
  'text/csv',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/octet-stream',
];

const storage = multer.memoryStorage();

export const uploadBulkFile = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const isAllowedExt = /\.(csv|xlsx|xls)$/i.test(file.originalname);
    if (isAllowedExt || ALLOWED_MIME.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(Object.assign(new Error('Formato de archivo no soportado. Usa .csv o .xlsx'), { statusCode: 400 }));
    }
  },
}).single('file');

// Fotos de la Evaluación de Labores (visita completa) — memoryStorage
// porque se suben directo a Google Drive (ver services/googleDrive/), mismo
// criterio que api-rest-banarica: nunca tocan el disco del servidor.
const ALLOWED_IMAGE_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

export const uploadFotosLabor = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_IMAGE_MIME.includes(file.mimetype)) cb(null, true);
    else cb(Object.assign(new Error('Formato de imagen no soportado. Usa JPG, PNG, WEBP o HEIC'), { statusCode: 400 }));
  },
}).array('fotos', 60); // Una visita puede traer muchas fotos de varios lotes en un solo envío (más de 10 se rechazaban con «Unexpected field»).

// Correo del comprobante de aspersión: el PDF (armado en el navegador, con el mapa) y el KMZ del recorrido.
export const uploadCorreoComprobante = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
}).fields([
  { name: 'pdf', maxCount: 1 },
  { name: 'kmz', maxCount: 1 },
]);

// Recorrido de la aplicación (KML) del comprobante de aspersión, hasta 15 MB (los registros de vuelo del dron pueden ser grandes).
export const uploadKmlComprobante = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (/\.kml$/i.test(file.originalname || '') || /kml/i.test(file.mimetype || '')) cb(null, true);
    else cb(Object.assign(new Error('El recorrido debe ser un archivo .kml'), { statusCode: 400 }));
  },
}).single('kml');

// Firma del usuario para los documentos: solo PNG (fondo transparente), hasta 1 MB.
export const uploadFirmaUsuario = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'image/png') cb(null, true);
    else cb(Object.assign(new Error('La firma debe ser una imagen PNG'), { statusCode: 400 }));
  },
}).single('firma');

// PDF de una visita de Sanidad Vegetal, generado en el navegador (jsPDF) y
// mandado al backend solo para adjuntarlo al aviso de revisión aprobada —
// nunca se guarda, se usa en memoria y se descarta tras enviar el correo.
export const uploadPdfLabor = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'application/pdf') cb(null, true);
    else cb(Object.assign(new Error('El archivo debe ser un PDF'), { statusCode: 400 }));
  },
}).single('pdf');

// PDF del aviso de aspersión (Sanidad Vegetal), generado en el navegador —
// mismo criterio que uploadPdfLabor: nunca se guarda, solo se adjunta al
// correo y se descarta.
export const uploadPdfAspersion = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'application/pdf') cb(null, true);
    else cb(Object.assign(new Error('El archivo debe ser un PDF'), { statusCode: 400 }));
  },
}).single('pdf');

// Aviso de aspersión: PDF de la finca («pdf») y, si la aspersión tiene pista, el de la pista («pdfPista»).
export const uploadPdfsAvisoAspersion = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'application/pdf') cb(null, true);
    else cb(Object.assign(new Error('El archivo debe ser un PDF'), { statusCode: 400 }));
  },
}).fields([
  { name: 'pdf', maxCount: 1 },
  { name: 'pdfPista', maxCount: 1 },
]);

// Excel del resumen semanal de Programación de Aspersiones, armado en el
// navegador (exceljs) — igual criterio que uploadPdfAspersion: nunca se
// guarda, solo se adjunta al correo del resumen semanal y se descarta.
export const uploadExcelAspersion = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const esXlsx = file.mimetype === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' || /\.xlsx$/i.test(file.originalname);
    if (esXlsx) cb(null, true);
    else cb(Object.assign(new Error('El archivo debe ser un Excel (.xlsx)'), { statusCode: 400 }));
  },
}).single('excel');

// Dump completo de la base de datos a importar (Configuración → Base de
// datos) — puede pesar bastante más que un cargue masivo normal, de ahí el
// límite propio y más generoso.
export const uploadSqlDump = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 300 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const isSql = /\.sql$/i.test(file.originalname);
    if (isSql) cb(null, true);
    else cb(Object.assign(new Error('Formato de archivo no soportado. Usa un .sql'), { statusCode: 400 }));
  },
}).single('file');

// Adjuntos de un Comunicado (Configuración → Comunicados) — memoryStorage
// porque se mandan directo como adjunto del correo, nunca tocan disco.
// Tipos comunes de oficina/imagen; el límite por archivo y de cantidad
// evita mensajes gigantes que muchos SMTP rechazan.
const ALLOWED_ADJUNTO_MIME = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  'text/plain',
];

export const uploadComunicadoAdjuntos = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 5 },
  fileFilter: (_req, file, cb) => {
    const isAllowedExt = /\.(pdf|jpe?g|png|webp|docx?|xlsx?|csv|txt)$/i.test(file.originalname);
    if (isAllowedExt || ALLOWED_ADJUNTO_MIME.includes(file.mimetype)) cb(null, true);
    else cb(Object.assign(new Error('Formato de adjunto no soportado'), { statusCode: 400 }));
  },
}).array('adjuntos', 5);

export default uploadBulkFile;

// Fotos, cartas de autorización e informes (PDF) de una orden de mantenimiento: hasta 10 archivos de 15 MB, directo a Google Drive.
// Evidencias de mantenimiento: fotos, PDF y videos cortos (p. ej. la prueba de funcionamiento del equipo).
const ALLOWED_MANTENIMIENTO_MIME = [...ALLOWED_IMAGE_MIME, 'application/pdf', 'video/mp4', 'video/quicktime', 'video/3gpp', 'video/webm'];
export const uploadAdjuntosMantenimiento = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 60 * 1024 * 1024, files: 10 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MANTENIMIENTO_MIME.includes(file.mimetype)) cb(null, true);
    else cb(Object.assign(new Error('Formato no soportado. Usa imágenes (JPG, PNG, WEBP, HEIC), PDF o video (MP4, MOV)'), { statusCode: 400 }));
  },
}).array('archivos', 10);

// Evidencias de un incidente: fotos, videos, PDF, Word o Excel, hasta 10 de 60 MB en `archivos`.
const ALLOWED_INCIDENTE_MIME = [...ALLOWED_MANTENIMIENTO_MIME, ...ALLOWED_ADJUNTO_MIME];
export const uploadArchivosIncidente = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 60 * 1024 * 1024, files: 10 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_INCIDENTE_MIME.includes(file.mimetype)) cb(null, true);
    else cb(Object.assign(new Error('Formato no soportado. Usa imágenes, video (MP4, MOV), PDF, Word o Excel'), { statusCode: 400 }));
  },
}).array('archivos', 10);

// Fotos del sello de la mezcla (aspersión con dron): de 1 a 3 imágenes en el campo `foto`.
export const uploadFotoSello = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 3 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_IMAGE_MIME.includes(file.mimetype)) cb(null, true);
    else cb(Object.assign(new Error('La foto del sello debe ser una imagen (JPG, PNG, WEBP o HEIC)'), { statusCode: 400 }));
  },
}).array('foto', 3);

// Soportes de un gasto de caja menor (fotos o PDF de la factura): hasta 5 archivos de 15 MB en el campo `soportes`.
export const uploadSoportesCajaMenor = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 5 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MANTENIMIENTO_MIME.includes(file.mimetype)) cb(null, true);
    else cb(Object.assign(new Error('Formato no soportado. Usa imágenes (JPG, PNG, WEBP, HEIC) o PDF'), { statusCode: 400 }));
  },
}).array('soportes', 5);

// Archivos de certificaciones (certificado, informe de auditoría, evidencias de hallazgos): imágenes o PDF, hasta 10 de 20 MB en `archivos`.
export const uploadArchivosCertificacion = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024, files: 10 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MANTENIMIENTO_MIME.includes(file.mimetype)) cb(null, true);
    else cb(Object.assign(new Error('Formato no soportado. Usa imágenes (JPG, PNG, WEBP, HEIC) o PDF'), { statusCode: 400 }));
  },
}).array('archivos', 10);

// Soportes de una PQRS o de un mensaje: imágenes, PDF, Word o Excel, hasta 5 de 10 MB en `soportes`.
const ALLOWED_PQR_MIME = [
  ...ALLOWED_IMAGE_MIME,
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
];
export const uploadSoportesPqr = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 5 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_PQR_MIME.includes(file.mimetype)) cb(null, true);
    else cb(Object.assign(new Error('Formato no soportado. Usa imágenes, PDF, Word o Excel'), { statusCode: 400 }));
  },
}).array('soportes', 5);
