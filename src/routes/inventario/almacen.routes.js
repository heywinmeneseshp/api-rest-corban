import { Router } from 'express';
import { almacenController } from '../../controllers/inventario/almacen.controller.js';
import { auth } from '../../middlewares/auth.middleware.js';
import { permission } from '../../middlewares/permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { PERMISSIONS } from '../../constants/permissions.constants.js';
import {
  createAlmacenSchema,
  updateAlmacenSchema,
  getAlmacenSchema,
  listAlmacenSchema,
  cerrarPrecintoSchema,
  abrirPrecintoSchema,
  archivoPrecintoSchema,
} from '../../validators/inventario/almacen.validator.js';
import { almacenPrecintoController } from '../../controllers/inventario/almacenPrecinto.controller.js';
import { uploadFotoSello } from '../../middlewares/upload.middleware.js';

const router = Router();

// Lectura de catálogo de referencia: basta con tener sesión. Otros módulos (Mezclas, Aspersiones, Insumos, Usuarios, la app
// móvil y las demás pantallas de Inventarios/Equipos) usan estas listas en sus desplegables. Crear/editar/eliminar sí exige permiso.
router.get('/tree', auth, almacenController.tree);
// Precinto de seguridad (contenedores): estado, trazabilidad, cierre y apertura. Ver almacenPrecinto.service.js.
const VER_PRECINTO = [PERMISSIONS.INVENTARIO_ALMACENES_PRECINTO_VER, PERMISSIONS.INVENTARIO_ALMACENES_PRECINTO_REGISTRAR];
router.get('/precintos', auth, permission(...VER_PRECINTO), almacenPrecintoController.listar);
router.get('/precintos/disponibles', auth, permission(PERMISSIONS.INVENTARIO_ALMACENES_PRECINTO_REGISTRAR), almacenPrecintoController.disponibles);
router.get('/precintos/historico', auth, permission(...VER_PRECINTO), almacenPrecintoController.historico);
router.get('/precintos/archivos/:eventoUuid', auth, permission(...VER_PRECINTO), validate(archivoPrecintoSchema), almacenPrecintoController.archivo);
router.get('/:uuid/precinto', auth, permission(...VER_PRECINTO), validate(getAlmacenSchema), almacenPrecintoController.trazabilidad);
router.post('/:uuid/precinto/cerrar', auth, permission(PERMISSIONS.INVENTARIO_ALMACENES_PRECINTO_REGISTRAR), uploadFotoSello, validate(cerrarPrecintoSchema), almacenPrecintoController.cerrar);
router.post('/:uuid/precinto/abrir', auth, permission(PERMISSIONS.INVENTARIO_ALMACENES_PRECINTO_REGISTRAR), uploadFotoSello, validate(abrirPrecintoSchema), almacenPrecintoController.abrir);
router.get('/', auth, validate(listAlmacenSchema), almacenController.list);
router.post('/', auth, permission(PERMISSIONS.INVENTARIO_ALMACENES_CREAR), validate(createAlmacenSchema), almacenController.create);
router.get('/:uuid', auth, validate(getAlmacenSchema), almacenController.getByUuid);
router.put('/:uuid', auth, permission(PERMISSIONS.INVENTARIO_ALMACENES_EDITAR), validate(updateAlmacenSchema), almacenController.update);
router.delete('/:uuid', auth, permission(PERMISSIONS.INVENTARIO_ALMACENES_ELIMINAR), validate(getAlmacenSchema), almacenController.remove);

export default router;
